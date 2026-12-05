import * as THREE from 'three';
import { CONFIG } from '../config.js';
import {
  createCombinedColumnBoxes,
  getCachedSculptedData,
  mergeVoxelBoxesToGeometry,
  hash3,
} from './VoxelSculptor.js';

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

export function applyWorldBoxUVs(geometry, w, h, d, tileSize = 2.0) {
  const uv = geometry.attributes.uv;
  const faceDims = [
    [d / tileSize, h / tileSize],
    [d / tileSize, h / tileSize],
    [w / tileSize, d / tileSize],
    [w / tileSize, d / tileSize],
    [w / tileSize, h / tileSize],
    [w / tileSize, h / tileSize],
  ];

  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceDims[face];
    const base = face * 4;
    for (let i = 0; i < 4; i++) {
      const idx = base + i;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  }
  uv.needsUpdate = true;
  return geometry;
}

export class StageBase {
  constructor(id, name, description) {
    this.id = id;
    this.name = name;
    this.description = description;
    this.group = new THREE.Group();
    this.animatedLights = [];
    this.animatedMeshes = [];
    this.destructibles = [];
    /** @type {Map<string, object>} */
    this.destructibleMap = new Map();
    this.collapseQueue = [];
    this.dustPoints = null;
    this.spawns = [];
    this.recoveryPoints = [];
    this.aiWaypoints = [];
    this.maxBound = 80.0;
    this._sculptSeed = 1;
    this._nextBlockNum = 1;
  }

  build(scene, physics, texFactory) {
    throw new Error('StageBase.build() must be implemented by subclass.');
  }

  getNearestRecoveryPoint(pos) {
    if (!this.recoveryPoints || this.recoveryPoints.length === 0) {
      return new THREE.Vector3(0, 7.0, 0);
    }
    let best = this.recoveryPoints[0];
    let bestDistSq = Infinity;
    for (let i = 0; i < this.recoveryPoints.length; i++) {
      const rp = this.recoveryPoints[i];
      const dx = rp.x - pos.x;
      const dz = rp.z - pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = rp;
      }
    }
    return best;
  }

  addPhysicsOnlyBox(physics, x, y, z, w, h, d, wallRunnable = true, wallGroupId = null) {
    return physics.addBox(x, y, z, w, h, d, wallRunnable, null, wallGroupId);
  }

  addPhysicsOnlyOrientedBox(physics, x, y, z, w, h, d, yaw = 0, wallRunnable = true, wallGroupId = null) {
    if (physics && physics.addOrientedBox) {
      return physics.addOrientedBox(x, y, z, w, h, d, yaw, wallRunnable, null, wallGroupId);
    }
    return physics.addBox(x, y, z, w, h, d, wallRunnable, null, wallGroupId);
  }

  addPhysicsOnlyRamp(physics, x, baseY, z, length, rise, width, yaw = 0, dirSign = 1, thickness = 1.15) {
    if (physics && physics.addRamp) {
      return physics.addRamp(x, baseY, z, length, rise, width, yaw, dirSign, thickness);
    }
    return physics.addBox(x, baseY + rise * 0.5, z, length, rise, width, false, null, null);
  }

  addSolidBox(physics, x, y, z, w, h, d, material, options = {}) {
    const {
      wallRunnable = true,
      castShadow = true,
      receiveShadow = true,
      tileSize = 2.5,
    } = options;

    const geo = applyWorldBoxUVs(new THREE.BoxGeometry(w, h, d), w, h, d, tileSize);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    this.group.add(mesh);

    physics.addBox(x, y, z, w, h, d, wallRunnable, null);
    return mesh;
  }

  /**
   * 元の立体彫刻パーツ（boxes）をそのまま保持する遅延展開・穿孔破壊オブジェクトを追加
   * 穴が開いた後も同一の立体彫刻パーツ＆同一の無UVマテリアルで再結合するため、質感が一切変わらない
   */
  addSculptedDestructible(physics, x, y, z, w, h, d, style = 'wall', options = {}) {
    const {
      wallRunnable = true,
      hp = CONFIG.DESTRUCTIBLE_HP,
      debrisColor = 0x525d61,
      canCollapse = true,
      isFloorTile = false,
      isFloatingAnchor = false,
      anchoredToCeiling = false,
      instantDropOnBreak = false,
      shatterOnImpact = false,
      shatterToRubble = false,
      rubbleCount = 7,
      collapseRatio = 0,
      collapseOnTopSevered = false,
      crushDamage = null,
      dropStraight = false,
      debrisCount = 12,
      wallGroupId = null,
    } = options;

    const blockId = `blk_${this._nextBlockNum++}`;
    const variant = this._sculptSeed++ % 3;
    let baseGeo;
    let baseBoxes;
    let ownsBaseGeometry = false;

    if (style === 'column' && h > 4.6) {
      const segs = Math.max(2, Math.round(h / 2.9));
      baseBoxes = createCombinedColumnBoxes(segs, w, h / segs, d, 1.37 + variant * 13.7 + this._nextBlockNum);
      baseGeo = mergeVoxelBoxesToGeometry(baseBoxes);
      ownsBaseGeometry = true;
    } else {
      const cached = getCachedSculptedData(style, w, h, d, variant);
      baseGeo = cached.geometry;
      baseBoxes = cached.boxes;
    }

    // 1枚目と同じクリーンでマットなボクセル質感（UVなしジオメトリと完全整合）
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: isFloorTile ? 0.78 : 0.72,
      metalness: 0.08,
    });

    const mesh = new THREE.Mesh(baseGeo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = !isFloorTile;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const resolvedWallGroup = wallGroupId !== null ? wallGroupId : blockId;

    const block = {
      blockId,
      style,
      basePos: new THREE.Vector3(x, y, z),
      size: new THREE.Vector3(w, h, d),
      baseGeometry: baseGeo,
      baseBoxes,
      ownsBaseGeometry,
      carvedGeometry: null,
      mesh,
      mat,
      hp,
      maxHp: hp,
      debrisColor,
      canCollapse,
      isFloorTile,
      isFloatingAnchor: Boolean(isFloatingAnchor),
      anchoredToCeiling: Boolean(anchoredToCeiling),
      instantDropOnBreak: Boolean(instantDropOnBreak),
      shatterOnImpact: Boolean(shatterOnImpact),
      shatterToRubble: Boolean(shatterToRubble),
      rubbleCount,
      collapseRatio: typeof collapseRatio === 'number' ? collapseRatio : 0,
      collapseOnTopSevered: Boolean(collapseOnTopSevered),
      crushDamage: typeof crushDamage === 'number' ? crushDamage : null,
      dropStraight: Boolean(dropStraight),
      isSlopedSpan: false,
      yaw: 0,
      cosY: 1,
      sinY: 0,
      dependentBlocks: [],
      debrisCount,
      wallRunnable,
      wallGroupId: resolvedWallGroup,
      destroyed: false,
      queuedForCollapse: false,
      shakeTimer: 0,
      collider: null,
      // 遅延セルグリッド穿孔状態
      expanded: false,
      gridDims: null,   // { nx, ny, nz, cw, ch, cd }
      cells: null,      // Array<{ alive, hp, maxHp, boxes }>
      cellColliders: [],
    };

    block.collider = physics.addBox(x, y, z, w, h, d, wallRunnable, block, resolvedWallGroup);
    this.destructibles.push(block);
    this.destructibleMap.set(blockId, block);
    return block;
  }

  /**
   * 破壊可能な斜め・上下傾斜アーチ橋スパン（v50：縦3ブロック層［表層・中層・下層］＋チェーン連結支持対応）
   * - 表層（layerIdx=2：石畳・苔・欄干・灯籠）・中層（layerIdx=1：石材コア）・下層（layerIdx=0：アーチ底面・迫石）
   * - エーテルのフルチャージ攻撃を同じ箇所へ3発撃ち込むと、表層→中層→下層と少しずつ欠けて貫通！
   * - 途中を断ち切って岩山・橋脚から孤立した塊は宙に浮かず即座に落下→湖面で瓦礫ブロックとして残存
   */
  addSlopedDestructibleBridgeSpan(physics, opts) {
    const {
      x0, y0, z0, x1, y1, z1,
      width = 10.6,
      archDepth = 3.4,
      crystalHex = 0x0ea5e9,
      hp = 165,
      collapseRatio = 0.24,
      shatterToRubble = true,
      rubbleCount = 7,
      debrisColor = 0x465764,
      crushDamage = 24,
      wallGroupId = null,
      bridgeChainId = null,
      chainIndex = 0,
      anchorLeftEnd = false,
      anchorRightEnd = false,
      seed = 1,
    } = opts;

    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const rise = y1 - y0;
    if (len < 1.0) return null;

    const yaw = Math.atan2(-dz, dx);
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cx = (x0 + x1) * 0.5;
    const midY = (y0 + y1) * 0.5;
    const cz = (z0 + z1) * 0.5;

    const stoneCols = [0x45535d, 0x51606b, 0x3a464f, 0x5d6d79, 0x4a5963];
    const coreCols  = [0x34424d, 0x3d4c58, 0x2b3741, 0x445460];
    const mossCols  = [0x1d3b2c, 0x264b38, 0x162e22, 0x315e45];
    const rockCols  = [0x22303c, 0x2a3947, 0x334454];
    const pickCol = (arr, s) => arr[Math.abs(Math.floor(s * arr.length * 17.3)) % arr.length];

    const baseBoxes = [];
    const lanternDefs = [];
    const segs = 12; // nx=12 と完全同期して無駄なクリップ分割を防ぎ軽量化＆綺麗な断面を実現
    const stepLen = len / segs;
    const lanes = 5; // nz=5 と同期
    const laneW = width / lanes;

    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs;
      const lx = -len * 0.5 + (i + 0.5) * stepLen;
      const topYLocal = (t - 0.5) * rise;
      const archCurve = Math.sin(t * Math.PI);
      const deckThick = Math.max(1.5, archDepth * (1.06 - archCurve * 0.50));
      const layerH = deckThick / 3.0;
      const n = hash3(i * 3.1, seed, 5.1);
      const n2 = hash3(i * 7.3, seed, 9.4);

      // 1. 縦3層×横5レーンの細密石積み構造（表層=2 / 中層=1 / 下層=0）
      for (let li = 0; li < lanes; li++) {
        const lz = -width * 0.5 + (li + 0.5) * laneW;
        const ln = hash3(i * 7 + li * 3, seed, 3.7);
        const isOuter = li === 0 || li === lanes - 1;

        // 下層（layerIdx: 0）：深いアーチ底面石積み
        baseBoxes.push({
          x: lx,
          y: topYLocal - deckThick + layerH * 0.5,
          z: lz,
          w: stepLen * 1.03,
          h: layerH * 1.04,
          d: laneW * 1.02,
          color: pickCol(coreCols, ln + 0.2),
          ao: 0.62 + archCurve * 0.16 + (ln - 0.5) * 0.12,
          layerIdx: 0,
        });

        // 中層（layerIdx: 1）：表層が欠けると露出する内部石材コア
        baseBoxes.push({
          x: lx,
          y: topYLocal - layerH * 1.5,
          z: lz,
          w: stepLen * 1.03,
          h: layerH * 1.04,
          d: laneW * 1.02,
          color: pickCol(coreCols, ln + 0.6),
          ao: 0.72 + archCurve * 0.14 + (ln - 0.5) * 0.12,
          layerIdx: 1,
        });

        // 表層（layerIdx: 2）：上面の風化古代石畳
        baseBoxes.push({
          x: lx,
          y: topYLocal - layerH * 0.5,
          z: lz,
          w: stepLen * 1.03,
          h: layerH * 1.04,
          d: laneW * 1.02,
          color: pickCol(stoneCols, ln),
          ao: 0.84 + archCurve * 0.12 + (ln - 0.5) * 0.12,
          layerIdx: 2,
        });

        // 表層上面の自然苔パッチ（外側レーン中心に侵食）
        const mn = hash3(i * 5 + li, seed, 11.2);
        if ((isOuter && mn > 0.34) || (!isOuter && mn > 0.78)) {
          baseBoxes.push({
            x: lx,
            y: topYLocal + 0.04,
            z: lz,
            w: stepLen * 0.88,
            h: 0.18,
            d: laneW * 0.88,
            color: pickCol(mossCols, mn),
            ao: 0.92 + mn * 0.12,
            layerIdx: 2,
          });
        }
      }

      // 2. 両側面の迫石リブ（下層=0）＆軒飾りモールディング（表層=2）
      for (const s of [-1, 1]) {
        const edgeZ = s * (width * 0.5 - 0.18);
        baseBoxes.push({
          x: lx, y: topYLocal - deckThick + 0.24, z: edgeZ,
          w: stepLen * 0.86, h: 0.46, d: 0.54,
          color: pickCol(stoneCols, i * 0.4 + s),
          ao: 0.74 + archCurve * 0.16,
          layerIdx: 0,
        });
        baseBoxes.push({
          x: lx, y: topYLocal - 0.28, z: s * (width * 0.5 + 0.06),
          w: stepLen * 0.98, h: 0.30, d: 0.36,
          color: 0x5d6d79, ao: 0.88,
          layerIdx: 2,
        });
      }

      // 3. 両脇の豪華な装飾石柱＋発光クリスタル灯籠（霧峡の古代遺跡ライト同等）＆風化手すり（表層=2）
      const isPillar = i === 1 || i === segs - 2 || i === Math.floor(segs * 0.5);
      for (const s of [-1, 1]) {
        const railZ = s * (width * 0.5 - 0.36);
        if (isPillar) {
          baseBoxes.push({ x: lx, y: topYLocal + 0.72, z: railZ, w: 0.84, h: 1.44, d: 0.84, color: 0x4a5963, ao: 0.90, layerIdx: 2 });
          baseBoxes.push({ x: lx, y: topYLocal + 1.54, z: railZ, w: 1.00, h: 0.24, d: 1.00, color: 0x5d6d79, ao: 1.00, layerIdx: 2 });
          baseBoxes.push({ x: lx, y: topYLocal + 2.40, z: railZ, w: 0.72, h: 0.18, d: 0.72, color: 0x5d6d79, ao: 0.96, layerIdx: 2 });
          lanternDefs.push({
            x: lx,
            y: topYLocal + 1.98,
            z: railZ,
            ix: i,
            iz: s < 0 ? 0 : (lanes - 1),
            phase: (i * 1.37 + (s > 0 ? 2.1 : 0.4)) % 6.28,
          });
        } else if (n > 0.24 && hash3(i, s, seed) > 0.24) {
          baseBoxes.push({ x: lx, y: topYLocal + 0.44, z: railZ, w: 0.36, h: 0.86, d: 0.36, color: pickCol(stoneCols, n), ao: 0.84, layerIdx: 2 });
          if (n2 > 0.34) {
            baseBoxes.push({ x: lx, y: topYLocal + 0.90, z: railZ, w: stepLen * 0.98, h: 0.20, d: 0.46, color: 0x5d6d79, ao: 0.94, layerIdx: 2 });
          }
        }
      }

      // 4. 橋側面へ食い込む自然岩塊＆苔（中層=1 / 表層=2）
      if (i === 4 || i === 8) {
        const sideS = i % 2 === 0 ? 1 : -1;
        const gz = sideS * (width * 0.5 + 0.65);
        baseBoxes.push({ x: lx, y: topYLocal - 1.1, z: gz, w: 3.0, h: 2.2, d: 2.4, color: pickCol(rockCols, n), ao: 0.72, layerIdx: 1 });
        baseBoxes.push({ x: lx, y: topYLocal + 0.35, z: gz, w: 2.5, h: 0.60, d: 2.1, color: pickCol(mossCols, n2), ao: 0.94, layerIdx: 2 });
      }
    }

    const baseGeo = mergeVoxelBoxesToGeometry(baseBoxes);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.08,
    });
    const mesh = new THREE.Mesh(baseGeo, mat);
    mesh.position.set(cx, midY, cz);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // 霧峡の古代遺跡ライトと同じ「眩しい白コア＋半透明グロー外殻」を橋ランタンへ装着（破壊セルと連動消滅）
    const lanterns = [];
    if (lanternDefs.length > 0) {
      const coreGeo = new THREE.BoxGeometry(0.40, 0.56, 0.40);
      const outerGeo = new THREE.BoxGeometry(0.66, 0.74, 0.66);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const glowHex = crystalHex === 0xa855f7 ? 0xc084fc : 0x38bdf8;
      const outerMat = new THREE.MeshBasicMaterial({
        color: glowHex,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      });
      for (let li = 0; li < lanternDefs.length; li++) {
        const ld = lanternDefs[li];
        const lGroup = new THREE.Group();
        lGroup.position.set(ld.x, ld.y, ld.z);
        const core = new THREE.Mesh(coreGeo, coreMat);
        const outer = new THREE.Mesh(outerGeo, outerMat);
        lGroup.add(core);
        lGroup.add(outer);
        mesh.add(lGroup);
        lanterns.push({ group: lGroup, core, outer, ix: ld.ix, iz: ld.iz, phase: ld.phase });
      }
    }

    const blockId = `blk_${this._nextBlockNum++}`;
    const resolvedWallGroup = wallGroupId !== null ? wallGroupId : blockId;
    const totalH = Math.abs(rise) + archDepth + 2.6;
    const rampThick = Math.max(1.85, archDepth * 0.72);

    const block = {
      blockId,
      style: 'slopedBridge',
      basePos: new THREE.Vector3(cx, midY, cz),
      size: new THREE.Vector3(len, totalH, width),
      baseGeometry: baseGeo,
      baseBoxes,
      ownsBaseGeometry: true,
      carvedGeometry: null,
      mesh,
      mat,
      lanterns,
      hp,
      maxHp: hp,
      debrisColor,
      canCollapse: true,
      isFloorTile: false,
      isFloatingAnchor: false,
      anchoredToCeiling: false,
      instantDropOnBreak: false,
      shatterOnImpact: true,
      shatterToRubble: Boolean(shatterToRubble),
      rubbleCount,
      collapseRatio,
      collapseOnTopSevered: false,
      crushDamage,
      dropStraight: true,
      isSlopedSpan: true,
      yaw,
      cosY,
      sinY,
      slopeBaseY: y0,
      slopeRise: rise,
      archDepth,
      spanLength: len,
      spanWidth: width,
      spanThickness: rampThick,
      bridgeChainId,
      chainIndex,
      anchorLeftEnd: Boolean(anchorLeftEnd),
      anchorRightEnd: Boolean(anchorRightEnd),
      leftPier: null,
      rightPier: null,
      origLeftPier: null,
      origRightPier: null,
      dependentBlocks: [],
      debrisCount: 14,
      wallRunnable: false,
      wallGroupId: resolvedWallGroup,
      destroyed: false,
      queuedForCollapse: false,
      shakeTimer: 0,
      collider: null,
      expanded: false,
      gridDims: null,
      cells: null,
      cellColliders: [],
    };

    block.collider = physics.addRamp(cx, y0, cz, len + 0.7, rise, width, yaw, 1, rampThick, block, resolvedWallGroup);
    this.destructibles.push(block);
    this.destructibleMap.set(blockId, block);
    return block;
  }

  addDestructibleFloorGrid(physics, centerX, baseY, centerZ, totalW, totalD, cols, rows, debrisColor = 0x566165) {
    const thickness = 0.42;
    const tileW = totalW / cols;
    const tileD = totalD / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = centerX - totalW * 0.5 + tileW * (c + 0.5);
        const tz = centerZ - totalD * 0.5 + tileD * (r + 0.5);
        this.addSculptedDestructible(
          physics,
          tx,
          baseY + thickness * 0.5,
          tz,
          tileW - 0.03,
          thickness,
          tileD - 0.03,
          'floorSlab',
          {
            wallRunnable: false,
            hp: CONFIG.FLOOR_SURFACE_HP,
            debrisColor,
            canCollapse: false,
            isFloorTile: true,
            debrisCount: 8,
          }
        );
      }
    }
  }

  addSculptedStairs(physics, voxelBatch, startX, startY, startZ, width, totalHeight, totalDepth, dirX, dirZ) {
    const stepCount = Math.ceil(totalHeight / 0.48);
    const stepH = totalHeight / stepCount;
    const stepD = totalDepth / stepCount;
    const stoneCols = [0x4c565a, 0x566166, 0x424b4f, 0x5e696e];
    const mossCols = [0x2e4e2c, 0x3b6335, 0x264125];

    for (let i = 0; i < stepCount; i++) {
      const curH = stepH * (i + 1);
      const offset = stepD * (i + 0.5);
      const cx = startX + dirX * offset;
      const cz = startZ + dirZ * offset;
      const w = dirX !== 0 ? stepD + 0.05 : width;
      const d = dirZ !== 0 ? stepD + 0.05 : width;

      physics.addBox(cx, startY + curH * 0.5, cz, w, curH, d, false, null);

      const slabCount = Math.max(4, Math.round(width / 1.15));
      const slabSpan = width / slabCount;
      const topY = startY + curH;

      if (curH > stepH * 1.1) {
        const subH = curH - stepH;
        voxelBatch.add(cx, startY + subH * 0.5, cz, w * 0.96, subH, d * 0.96, 0x333c40, 0.78);
      }

      for (let s = 0; s < slabCount; s++) {
        const offLat = -width * 0.5 + slabSpan * (s + 0.5);
        const n = hash3(i * 3.1, s * 5.7, startX + startZ);
        const sx = dirX !== 0 ? cx + (n - 0.5) * 0.08 : cx + offLat;
        const sz = dirZ !== 0 ? cz + (n - 0.5) * 0.08 : cz + offLat;
        const bw = dirX !== 0 ? stepD * (0.96 + n * 0.1) : slabSpan * 0.94;
        const bd = dirZ !== 0 ? stepD * (0.96 + n * 0.1) : slabSpan * 0.94;
        const bh = stepH * (0.92 + n * 0.14);

        const col = stoneCols[Math.floor(n * stoneCols.length) % stoneCols.length];
        voxelBatch.add(sx, topY - bh * 0.5, sz, bw, bh, bd, col, 0.9 + n * 0.16);

        if (s === 0 || s === slabCount - 1 || n > 0.76) {
          const mCol = mossCols[Math.floor(hash3(i, s, 9) * mossCols.length) % mossCols.length];
          voxelBatch.add(
            sx + (s === 0 ? -0.18 : s === slabCount - 1 ? 0.18 : 0),
            topY + 0.06,
            sz,
            0.38 + n * 0.25,
            0.14,
            0.38 + n * 0.25,
            mCol,
            0.95
          );
        }
      }
    }
  }

  // ===========================================================================
  // 彫刻パーツ直抜き・全構造物穿孔破壊（質感完全維持＆柱の中抜き上部崩落）
  // ===========================================================================
  _cellIndex(dims, ix, iy, iz) {
    return (iy * dims.nz + iz) * dims.nx + ix;
  }

  _getCellWorldCenter(block, ix, iy, iz) {
    const { cw, ch, cd } = block.gridDims;
    if (block.isSlopedSpan) {
      const { nx, ny } = block.gridDims;
      const lx = -block.spanLength * 0.5 + cw * (ix + 0.5);
      const t = (ix + 0.5) / Math.max(1, nx);
      const topYLocal = (t - 0.5) * block.slopeRise;
      const archCurve = Math.sin(t * Math.PI);
      const deckThick = Math.max(1.5, (block.archDepth || 3.4) * (1.06 - archCurve * 0.50));
      const layerH = deckThick / Math.max(1, ny);
      const ly = topYLocal - deckThick + (iy + 0.5) * layerH;
      const lz = -block.spanWidth * 0.5 + cd * (iz + 0.5);
      return new THREE.Vector3(
        block.basePos.x + lx * block.cosY + lz * block.sinY,
        block.basePos.y + ly,
        block.basePos.z - lx * block.sinY + lz * block.cosY
      );
    }
    return new THREE.Vector3(
      block.basePos.x - block.size.x * 0.5 + cw * (ix + 0.5),
      block.basePos.y - block.size.y * 0.5 + ch * (iy + 0.5),
      block.basePos.z - block.size.z * 0.5 + cd * (iz + 0.5)
    );
  }

  /**
   * 元の立体彫刻ボックス群（baseBoxes）を1ピクセルも見た目を変えずに各セルへ紐づける
   * - レンガ・苔・歯飾り・敷石などの小パーツは分割せず中心セルへそのまま所属（歯抜けの自然な断面）
   * - 柱軸・リング・石梁・橋下支えなどの複数セルに跨る長大パーツのみセル境界で厳密クリップ分割
   */
  _assignSculptedBoxesToCells(block) {
    const dims = block.gridDims;
    const { nx, ny, nz, cw, ch, cd } = dims;
    const halfX = (block.isSlopedSpan ? block.spanLength : block.size.x) * 0.5;
    const halfY = block.size.y * 0.5;
    const halfZ = (block.isSlopedSpan ? block.spanWidth : block.size.z) * 0.5;
    const baseBoxes = block.baseBoxes || [];

    const clampIdx = (v, maxN) => Math.max(0, Math.min(maxN - 1, v));

    for (let i = 0; i < baseBoxes.length; i++) {
      const b = baseBoxes[i];
      const hasExplicitLayer = block.isSlopedSpan && b.layerIdx !== undefined;
      const splitX = nx > 1 && b.w > cw * 1.12;
      const splitY = !hasExplicitLayer && ny > 1 && b.h > ch * 1.12;
      const splitZ = nz > 1 && b.d > cd * 1.12;

      const bMinX = b.x - b.w * 0.5;
      const bMaxX = b.x + b.w * 0.5;
      const bMinY = b.y - b.h * 0.5;
      const bMaxY = b.y + b.h * 0.5;
      const bMinZ = b.z - b.d * 0.5;
      const bMaxZ = b.z + b.d * 0.5;

      const ixStart = splitX ? clampIdx(Math.floor((bMinX + halfX) / cw), nx) : clampIdx(Math.floor((b.x + halfX) / cw), nx);
      const ixEnd   = splitX ? clampIdx(Math.floor((bMaxX + halfX - 1e-5) / cw), nx) : ixStart;
      const iyStart = hasExplicitLayer
        ? clampIdx(b.layerIdx, ny)
        : (splitY ? clampIdx(Math.floor((bMinY + halfY) / ch), ny) : clampIdx(Math.floor((b.y + halfY) / ch), ny));
      const iyEnd   = hasExplicitLayer
        ? iyStart
        : (splitY ? clampIdx(Math.floor((bMaxY + halfY - 1e-5) / ch), ny) : iyStart);
      const izStart = splitZ ? clampIdx(Math.floor((bMinZ + halfZ) / cd), nz) : clampIdx(Math.floor((b.z + halfZ) / cd), nz);
      const izEnd   = splitZ ? clampIdx(Math.floor((bMaxZ + halfZ - 1e-5) / cd), nz) : izStart;

      for (let iy = iyStart; iy <= iyEnd; iy++) {
        let subY = b.y;
        let subH = b.h;
        if (splitY) {
          const cMinY = -halfY + iy * ch;
          const cMaxY = cMinY + ch;
          // 端セルでもパーツ本来の下限/上限を超えた膨張をさせず、1枚目の形状を厳密維持
          const loY = iy === 0 ? bMinY : Math.max(bMinY, cMinY);
          const hiY = iy === ny - 1 ? bMaxY : Math.min(bMaxY, cMaxY);
          if (hiY - loY < 0.02) continue;
          subH = hiY - loY;
          subY = (loY + hiY) * 0.5;
        }

        for (let iz = izStart; iz <= izEnd; iz++) {
          let subZ = b.z;
          let subD = b.d;
          if (splitZ) {
            const cMinZ = -halfZ + iz * cd;
            const cMaxZ = cMinZ + cd;
            const loZ = iz === 0 ? bMinZ : Math.max(bMinZ, cMinZ);
            const hiZ = iz === nz - 1 ? bMaxZ : Math.min(bMaxZ, cMaxZ);
            if (hiZ - loZ < 0.02) continue;
            subD = hiZ - loZ;
            subZ = (loZ + hiZ) * 0.5;
          }

          for (let ix = ixStart; ix <= ixEnd; ix++) {
            let subX = b.x;
            let subW = b.w;
            if (splitX) {
              const cMinX = -halfX + ix * cw;
              const cMaxX = cMinX + cw;
              const loX = ix === 0 ? bMinX : Math.max(bMinX, cMinX);
              const hiX = ix === nx - 1 ? bMaxX : Math.min(bMaxX, cMaxX);
              if (hiX - loX < 0.02) continue;
              subW = hiX - loX;
              subX = (loX + hiX) * 0.5;
            }

            const idx = this._cellIndex(dims, ix, iy, iz);
            block.cells[idx].boxes.push({
              x: subX,
              y: subY,
              z: subZ,
              w: subW,
              h: subH,
              d: subD,
              color: b.color,
              ao: b.ao,
            });
          }
        }
      }
    }
  }

  _expandToCarvableGrid(block, physics) {
    if (block.expanded) return;
    block.expanded = true;

    const { x: w, y: h, z: d } = block.size;
    let nx, ny, nz;

    if (block.isSlopedSpan) {
      // 斜め傾斜橋スパン：縦3層（表層・中層・下層）× 12×5（180セル）で1発ごとに少しずつ欠ける！
      nx = 12;
      ny = 3;
      nz = 5;
    } else if (block.style === 'stalactite') {
      // 鍾乳石：2×5〜6×2 の3Dセルで先端・中腹・付け根をキューブ塊ごとに削れる
      nx = 2;
      ny = Math.max(4, Math.min(6, Math.round(h / 2.2)));
      nz = 2;
    } else if (block.style === 'cavernCeiling' || block.style === 'cavernRock') {
      // 天井岩盤＆空中浮遊足場・飛び出し苔岩：4×2×4 の3Dセルで立体的に削り崩せる
      nx = Math.max(3, Math.min(4, Math.round(w / 2.0)));
      ny = 2;
      nz = Math.max(3, Math.min(4, Math.round(d / 2.0)));
    } else if (block.style === 'cavernBridge') {
      // 洞窟水平大石橋：細かい 12×1×4（48セル・1ブロック約2.6m×2.4m）で重厚な部分穿孔を実現
      nx = w >= d ? Math.max(8, Math.min(12, Math.round(w / 2.6))) : Math.max(3, Math.min(4, Math.round(w / 2.4)));
      ny = 1;
      nz = d > w ? Math.max(8, Math.min(12, Math.round(d / 2.6))) : Math.max(3, Math.min(4, Math.round(d / 2.4)));
    } else if (block.style === 'column' || block.style === 'libPillar') {
      nx = w >= 2.55 ? 3 : 2;
      nz = d >= 2.55 ? 3 : 2;
      ny = Math.max(2, Math.min(11, Math.round(h / 1.15)));
    } else if (block.style === 'beam' && block.collapseRatio > 0) {
      // 天空石梁：5×2×2 でキューブ単位に削れて崩壊進行で落下
      nx = w >= d ? 5 : 2;
      ny = 2;
      nz = d > w ? 5 : 2;
    } else if (block.style === 'beam' || block.style === 'libBridge') {
      nx = Math.max(1, Math.min(10, Math.round(w / 1.15)));
      ny = Math.max(1, Math.min(2, Math.round(h / 1.15)));
      nz = Math.max(1, Math.min(10, Math.round(d / 1.15)));
    } else if (block.style === 'wall' || block.style === 'bookshelf') {
      nx = w > 2.4 ? Math.max(3, Math.min(9, Math.round(w / 1.42))) : 1;
      nz = d > 2.4 ? Math.max(3, Math.min(9, Math.round(d / 1.42))) : 1;
      ny = Math.max(2, Math.min(10, Math.round(h / 1.45)));
    } else if (block.style === 'bookStack') {
      nx = Math.max(2, Math.min(4, Math.round(w / 1.25)));
      ny = Math.max(1, Math.min(3, Math.round(h / 1.05)));
      nz = Math.max(2, Math.min(4, Math.round(d / 1.25)));
    } else if (block.style === 'floorSlab') {
      nx = Math.max(2, Math.min(4, Math.round(w / 1.5)));
      ny = 1;
      nz = Math.max(2, Math.min(4, Math.round(d / 1.5)));
    } else {
      nx = Math.max(2, Math.min(8, Math.round(w / 1.45)));
      ny = h > 1.8 ? Math.max(2, Math.min(4, Math.round(h / 1.3))) : 1;
      nz = Math.max(2, Math.min(8, Math.round(d / 1.45)));
    }

    const cw = (block.isSlopedSpan ? block.spanLength : w) / nx;
    const ch = h / ny;
    const cd = (block.isSlopedSpan ? block.spanWidth : d) / nz;
    const dims = { nx, ny, nz, cw, ch, cd };
    block.gridDims = dims;

    let cellMaxHp = block.isFloorTile
      ? 36
      : ((block.style === 'column' || block.style === 'libPillar') ? 58 : (block.style === 'bookStack' ? 42 : 54));
    if (block.isSlopedSpan) {
      // 3層斜め大石橋：1層165HP（3層合計~500HP → エーテルフルチャージ3発で1箇所が貫通！）
      cellMaxHp = 165;
    } else if (block.style === 'cavernBridge') {
      cellMaxHp = 165;
    } else if (block.style === 'column' && block.maxHp > 120) {
      // 洞窟大石橋を支える高耐久石橋脚（hp:220 -> セルHP 128）
      cellMaxHp = Math.round(block.maxHp * 0.58);
    } else if (block.collapseRatio > 0 || block.collapseOnTopSevered) {
      cellMaxHp = Math.max(16, Math.min(42, Math.round(block.maxHp * 0.62)));
    }
    const total = nx * ny * nz;
    const cells = new Array(total);

    // 全セルを生存状態で初期化し、元の立体彫刻パーツをそのまま紐づける
    for (let i = 0; i < total; i++) {
      cells[i] = {
        alive: true,
        hp: cellMaxHp,
        maxHp: cellMaxHp,
        boxes: [],
      };
    }
    block.cells = cells;
    this._assignSculptedBoxesToCells(block);

    if (block.collider) {
      block.collider.active = false;
    }
    this._rebuildCarvedColliders(block, physics);
  }

  /**
   * 残存セル群（または崩落塊サブセット）が持つ元の立体彫刻パーツをそのまま再結合する
   * 無傷時と同じ mergeVoxelBoxesToGeometry() を使うため、質感・色・凹凸が1枚目の写真から完全に不変
   */
  _buildGeometryFromCells(block, cellPredicate, offsetLocal = null) {
    const dims = block.gridDims;
    const { nx, ny, nz } = dims;
    const collected = [];

    for (let iy = 0; iy < ny; iy++) {
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const idx = this._cellIndex(dims, ix, iy, iz);
          const cell = block.cells[idx];
          if (!cell.alive || !cellPredicate(idx, ix, iy, iz)) continue;
          const bList = cell.boxes;
          for (let k = 0; k < bList.length; k++) {
            collected.push(bList[k]);
          }
        }
      }
    }

    if (collected.length === 0) return null;
    const ox = offsetLocal ? offsetLocal.x : 0;
    const oy = offsetLocal ? offsetLocal.y : 0;
    const oz = offsetLocal ? offsetLocal.z : 0;
    return mergeVoxelBoxesToGeometry(collected, ox, oy, oz);
  }

  _rebuildCarvedMesh(block) {
    const newGeo = this._buildGeometryFromCells(block, () => true);
    if (block.carvedGeometry) {
      block.carvedGeometry.dispose();
      block.carvedGeometry = null;
    }
    if (!newGeo) {
      block.destroyed = true;
      block.mesh.visible = false;
      return false;
    }
    block.carvedGeometry = newGeo;
    block.mesh.geometry = newGeo;
    block.mesh.visible = true;
    block.mat.color.setRGB(1, 1, 1);
    if (block.lanterns && block.lanterns.length > 0 && block.gridDims && block.cells) {
      const topIy = block.gridDims.ny - 1;
      for (let li = 0; li < block.lanterns.length; li++) {
        const lt = block.lanterns[li];
        const cIdx = this._cellIndex(block.gridDims, lt.ix, topIy, lt.iz);
        lt.group.visible = Boolean(block.cells[cIdx] && block.cells[cIdx].alive);
      }
    }
    return true;
  }

  /**
   * 縦方向に連続する生存セルを1本のコライダーへマージ（負荷軽減＆壁キックの滑らかさを維持）
   */
  _rebuildCarvedColliders(block, physics) {
    if (!physics) return;
    for (let i = 0; i < block.cellColliders.length; i++) {
      physics.removeBox(block.cellColliders[i]);
    }
    block.cellColliders.length = 0;

    if (block.destroyed || !block.expanded) return;

    const dims = block.gridDims;
    const { nx, ny, nz, cw, ch, cd } = dims;

    // 斜め傾斜橋スパン（縦3層）：各列の最上生存層に合わせてスロープ高さを調整し、同一高さの連続区間をマージ！
    if (block.isSlopedSpan) {
      const halfL = block.spanLength * 0.5;
      const halfW = block.spanWidth * 0.5;
      const layerDropStep = Math.max(0.55, (block.archDepth || 3.4) * 0.24);

      const getColumnTopLayer = (ix, iz) => {
        for (let iy = ny - 1; iy >= 0; iy--) {
          if (block.cells[this._cellIndex(dims, ix, iy, iz)].alive) return iy;
        }
        return -1;
      };

      for (let iz = 0; iz < nz; iz++) {
        let ix = 0;
        while (ix < nx) {
          const topL = getColumnTopLayer(ix, iz);
          if (topL < 0) {
            ix++;
            continue;
          }
          const runStart = ix;
          while (ix < nx && getColumnTopLayer(ix, iz) === topL) {
            ix++;
          }
          const runEnd = ix;
          const t0 = runStart / nx;
          const t1 = runEnd / nx;
          const subLen = (runEnd - runStart) * cw;
          const subRise = (t1 - t0) * block.slopeRise;
          const missingTopLayers = (ny - 1) - topL;
          const subBaseY = block.slopeBaseY + t0 * block.slopeRise - missingTopLayers * layerDropStep;
          const subThick = Math.max(0.75, block.spanThickness * ((topL + 1) / Math.max(1, ny)));
          const lxCenter = -halfL + ((runStart + runEnd) * 0.5) * cw;
          const lzCenter = -halfW + (iz + 0.5) * cd;
          const wx = block.basePos.x + lxCenter * block.cosY + lzCenter * block.sinY;
          const wz = block.basePos.z - lxCenter * block.sinY + lzCenter * block.cosY;
          const subRamp = physics.addRamp(
            wx, subBaseY, wz,
            subLen + 0.35, subRise, cd + 0.15,
            block.yaw, 1, subThick,
            block, block.wallGroupId
          );
          block.cellColliders.push(subRamp);
        }
      }
      return;
    }
    const minWorldX = block.basePos.x - block.size.x * 0.5;
    const minWorldY = block.basePos.y - block.size.y * 0.5;
    const minWorldZ = block.basePos.z - block.size.z * 0.5;

    // 3D 貪欲結合（Y → X → Z Greedy Merge）：被弾後も残った平らな壁面を継ぎ目ゼロの大きな直方体コライダーへ統合！
    const visited = new Uint8Array(nx * ny * nz);
    const isFreeAlive = (x, y, z) => {
      const idx = this._cellIndex(dims, x, y, z);
      return !visited[idx] && block.cells[idx].alive;
    };

    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        for (let iy = 0; iy < ny; iy++) {
          if (!isFreeAlive(ix, iy, iz)) continue;

          // 1. Y方向へ最大限伸ばす
          let yEnd = iy + 1;
          while (yEnd < ny && isFreeAlive(ix, yEnd, iz)) {
            yEnd++;
          }

          // 2. X方向へ同じ高さ範囲のまま最大限伸ばす
          let xEnd = ix + 1;
          while (xEnd < nx) {
            let canX = true;
            for (let y = iy; y < yEnd; y++) {
              if (!isFreeAlive(xEnd, y, iz)) {
                canX = false;
                break;
              }
            }
            if (!canX) break;
            xEnd++;
          }

          // 3. Z方向へ同じ X×Y 断面のまま最大限伸ばす
          let zEnd = iz + 1;
          while (zEnd < nz) {
            let canZ = true;
            for (let x = ix; x < xEnd && canZ; x++) {
              for (let y = iy; y < yEnd; y++) {
                if (!isFreeAlive(x, y, zEnd)) {
                  canZ = false;
                  break;
                }
              }
            }
            if (!canZ) break;
            zEnd++;
          }

          for (let x = ix; x < xEnd; x++) {
            for (let y = iy; y < yEnd; y++) {
              for (let z = iz; z < zEnd; z++) {
                visited[this._cellIndex(dims, x, y, z)] = 1;
              }
            }
          }

          const box = physics.addBoxFromBounds(
            minWorldX + ix * cw,
            minWorldX + xEnd * cw,
            minWorldY + iy * ch,
            minWorldY + yEnd * ch,
            minWorldZ + iz * cd,
            minWorldZ + zEnd * cd,
            block.wallRunnable,
            block,
            block.wallGroupId
          );
          block.cellColliders.push(box);
        }
      }
    }
  }

  /**
   * 切り離したセル集合を「1枚目と同一の立体彫刻パーツのまま」1つの剛体崩落塊として落下させる
   */
  _spawnDetachedIsland(block, detachedSet, impactDir, vfx, sound, physics, attacker, seed, tag = 'isl') {
    if (detachedSet.size === 0) return false;

    const dims = block.gridDims;
    const { nx, ny, nz, cw, ch, cd } = dims;
    let minIx = nx, maxIx = -1, minIy = ny, maxIy = -1, minIz = nz, maxIz = -1;
    let touchedTop = false;

    for (const idx of detachedSet) {
      const iy = Math.floor(idx / (nx * nz));
      const rem = idx - iy * nx * nz;
      const iz = Math.floor(rem / nx);
      const ix = rem - iz * nx;
      if (ix < minIx) minIx = ix;
      if (ix > maxIx) maxIx = ix;
      if (iy < minIy) minIy = iy;
      if (iy > maxIy) maxIy = iy;
      if (iz < minIz) minIz = iz;
      if (iz > maxIz) maxIz = iz;
      if (iy === ny - 1) touchedTop = true;
    }

    let localCenter;
    let islandSize;
    let worldCenter;
    if (block.isSlopedSpan) {
      const midIx = (minIx + maxIx + 1) * 0.5;
      const lx = -block.spanLength * 0.5 + midIx * cw;
      const tMid = midIx / Math.max(1, nx);
      const ly = (tMid - 0.5) * block.slopeRise - (block.archDepth || 3.4) * 0.4;
      const lz = -block.spanWidth * 0.5 + ((minIz + maxIz + 1) * 0.5) * cd;
      localCenter = new THREE.Vector3(lx, ly, lz);
      islandSize = new THREE.Vector3(
        (maxIx - minIx + 1) * cw,
        Math.max(1.2, ((maxIy - minIy + 1) / Math.max(1, ny)) * (block.archDepth || 3.4)),
        (maxIz - minIz + 1) * cd
      );
      worldCenter = new THREE.Vector3(
        block.basePos.x + lx * block.cosY + lz * block.sinY,
        block.basePos.y + ly,
        block.basePos.z - lx * block.sinY + lz * block.cosY
      );
    } else {
      localCenter = new THREE.Vector3(
        -block.size.x * 0.5 + ((minIx + maxIx + 1) * 0.5) * cw,
        -block.size.y * 0.5 + ((minIy + maxIy + 1) * 0.5) * ch,
        -block.size.z * 0.5 + ((minIz + maxIz + 1) * 0.5) * cd
      );
      islandSize = new THREE.Vector3(
        (maxIx - minIx + 1) * cw,
        (maxIy - minIy + 1) * ch,
        (maxIz - minIz + 1) * cd
      );
      worldCenter = block.basePos.clone().add(localCenter);
    }

    const islandGeo = this._buildGeometryFromCells(block, (idx) => detachedSet.has(idx), localCenter);

    for (const idx of detachedSet) {
      block.cells[idx].alive = false;
      block.cells[idx].hp = 0;
    }

    if (vfx && islandGeo) {
      vfx.spawnFallingStructure(
        islandGeo,
        worldCenter,
        islandSize,
        impactDir,
        {
          isColumn: block.style === 'column',
          ownGeometry: true,
          hp: CONFIG.FALLING_COLUMN_HP,
          debrisColor: block.debrisColor,
          canSplitFurther: !block.shatterOnImpact,
          shatterOnImpact: block.shatterOnImpact,
          shatterToRubble: block.shatterToRubble,
          rubbleCount: Math.max(3, Math.min(7, Math.round(detachedSet.size / 14))),
          dropStraight: block.dropStraight,
          rotationY: block.yaw || 0,
          crushDamage: block.crushDamage,
          attacker,
          chunkId: `${block.blockId}_${tag}_${seed}`,
          seed,
        },
        physics
      );
      vfx.spawnPersistentDebris(worldCenter, islandSize, block.debrisColor, impactDir, 6);
      if (physics && vfx.wakeChunksAbove) {
        const halfSpan = Math.hypot(islandSize.x, islandSize.z) * 0.5 + 1.2;
        vfx.wakeChunksAbove({
          minX: worldCenter.x - halfSpan,
          maxX: worldCenter.x + halfSpan,
          minY: worldCenter.y - islandSize.y * 0.5 - 1.0,
          maxY: worldCenter.y + islandSize.y * 0.5 + 1.5,
          minZ: worldCenter.z - halfSpan,
          maxZ: worldCenter.z + halfSpan,
        }, physics);
      }
    }
    if (sound) sound.playWallShatter();
    return touchedTop;
  }

  /**
   * 柱専用の耐荷重チェック：
   * 下から上へ各段の断面を確認し、「残存率50%以下」または「中心コア貫通（真ん中に穴が空いた）」段を破断点として、
   * 破断面の薄い縁を砕きつつ、破断点より上に残った柱の上半分を元の立体彫刻のまま横倒し崩落させる！
   */
  _checkColumnStructuralFailure(block, impactDir, vfx, sound, physics, attacker, seed) {
    if ((block.style !== 'column' && block.style !== 'libPillar') || !block.canCollapse || block.anchoredToCeiling) return false;
    const dims = block.gridDims;
    const { nx, ny, nz, cw, ch, cd } = dims;
    const layerFullCount = nx * nz;
    let breakY = -1;

    for (let iy = 0; iy < ny - 1; iy++) {
      // この段より上に生存セルが1つも無ければ落とす対象が無いので終了
      let hasAliveAbove = false;
      for (let ay = iy + 1; ay < ny && !hasAliveAbove; ay++) {
        for (let iz = 0; iz < nz && !hasAliveAbove; iz++) {
          for (let ix = 0; ix < nx; ix++) {
            if (block.cells[this._cellIndex(dims, ix, ay, iz)].alive) {
              hasAliveAbove = true;
              break;
            }
          }
        }
      }
      if (!hasAliveAbove) break;

      let aliveInLayer = 0;
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          if (block.cells[this._cellIndex(dims, ix, iy, iz)].alive) {
            aliveInLayer += 1;
          }
        }
      }

      const damagedInLayer = layerFullCount - aliveInLayer;
      const halfOrLess = aliveInLayer <= Math.floor(layerFullCount * 0.5);
      // 3x3太柱では中心コア(1, iy, 1)が抜けて真ん中に穴が空いた状態（かつ2セル以上欠損）も即破断！
      const centerCoreHollow =
        nx === 3 && nz === 3 &&
        !block.cells[this._cellIndex(dims, 1, iy, 1)].alive &&
        damagedInLayer >= 2;

      if (halfOrLess || centerCoreHollow) {
        breakY = iy;
        break;
      }
    }

    if (breakY === -1) return false;

    // 1. 破断段（iy === breakY）に薄く残った縁セルは折れる瞬間に砕け散らせる
    const snappedPos = new THREE.Vector3();
    let snappedCount = 0;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const idx = this._cellIndex(dims, ix, breakY, iz);
        if (block.cells[idx].alive) {
          block.cells[idx].alive = false;
          block.cells[idx].hp = 0;
          snappedPos.add(this._getCellWorldCenter(block, ix, breakY, iz));
          snappedCount += 1;
        }
      }
    }
    if (snappedCount > 0 && vfx) {
      snappedPos.divideScalar(snappedCount);
      vfx.spawnWallChunks(
        snappedPos,
        new THREE.Vector3(cw * 1.1, ch * 0.9, cd * 1.1),
        impactDir,
        Math.min(2, snappedCount),
        {
          debrisColor: block.debrisColor,
          hp: CONFIG.WALL_CHUNK_HP,
          canSplitFurther: false,
          attacker,
          chunkIdPrefix: `${block.blockId}_snap_${seed}`,
          seed: ((seed + 19) >>> 0),
        },
        physics
      );
    }

    // 2. 破断点より上（iy > breakY）の全生存セルを1本の立体彫刻円柱塊として横倒し崩落！
    const upperSet = new Set();
    for (let iy = breakY + 1; iy < ny; iy++) {
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const idx = this._cellIndex(dims, ix, iy, iz);
          if (block.cells[idx].alive) {
            upperSet.add(idx);
          }
        }
      }
    }

    const res = this._spawnDetachedIsland(block, upperSet, impactDir, vfx, sound, physics, attacker, seed, 'coltop');
    if (block.dependentBlocks && block.dependentBlocks.length > 0) {
      // 柱の上半分が折れたら橋脚としての支持を失うため、即座にチェーン支持を再検証
      block.pierSevered = true;
      const affectedChains = new Set();
      for (let dIdx = 0; dIdx < block.dependentBlocks.length; dIdx++) {
        const dep = block.dependentBlocks[dIdx];
        if (!dep || dep.destroyed || dep.queuedForCollapse) continue;
        if (dep.isSlopedSpan && dep.bridgeChainId) {
          if (dep.leftPier === block) dep.leftPier = null;
          if (dep.rightPier === block) dep.rightPier = null;
          affectedChains.add(dep.bridgeChainId);
        } else {
          dep.queuedForCollapse = true;
          this.collapseQueue.push({
            block: dep,
            delay: 0.06 + dIdx * 0.05,
            impactDir: impactDir ? impactDir.clone() : new THREE.Vector3(0, -1, 0),
            attacker,
            seed: ((seed + 701 + dIdx * 23) >>> 0),
          });
        }
      }
      if (physics) {
        for (const cid of affectedChains) {
          this._resolveSlopedBridgeSupport(cid, physics, impactDir, vfx, sound, attacker, ((seed + 709) >>> 0));
        }
      }
    }
    return res;
  }

  /**
   * 2つのAABBが6方向（底面・上面・側面）で隣接または接触しているかを判定する
   */
  _boxesAdjacent(a, b, eps = 0.32, epsDown = 0.32) {
    const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);

    // X・Z方向で面重なりがあり、Y方向で接している（または a が b の上に載っている）
    if (ox >= 0.08 && oz >= 0.08) {
      const gapYab = a.minY - b.maxY;
      const gapYba = b.minY - a.maxY;
      if ((gapYab >= -0.6 && gapYab <= epsDown) || (gapYba >= -0.6 && gapYba <= eps) || oy > 0) {
        return true;
      }
    }
    // Y・Z方向で重なりがあり、X方向で接している
    if (oy >= 0.08 && oz >= 0.08 && ox >= -eps) return true;
    // X・Y方向で重なりがあり、Z方向で接している
    if (ox >= 0.08 && oy >= 0.08 && oz >= -eps) return true;
    return false;
  }

  /**
   * 展開済みブロック内の生存セルを6近傍連結成分ごとに分割し、
   * 各成分の縦マージ済みワールドAABB群と全体AABBを返す
   */
  _extractConnectedComponents(block) {
    const dims = block.gridDims;
    const { nx, ny, nz, cw, ch, cd } = dims;
    const total = nx * ny * nz;
    const visited = new Uint8Array(total);
    const minWorldX = block.basePos.x - block.size.x * 0.5;
    const minWorldY = block.basePos.y - block.size.y * 0.5;
    const minWorldZ = block.basePos.z - block.size.z * 0.5;
    const components = [];

    for (let start = 0; start < total; start++) {
      if (visited[start] || !block.cells[start].alive) continue;

      const cellSet = new Set();
      const q = [start];
      visited[start] = 1;
      cellSet.add(start);

      let qh = 0;
      while (qh < q.length) {
        const cur = q[qh++];
        const iy = Math.floor(cur / (nx * nz));
        const rem = cur - iy * nx * nz;
        const iz = Math.floor(rem / nx);
        const ix = rem - iz * nx;

        const nbrs = [
          [ix + 1, iy, iz],
          [ix - 1, iy, iz],
          [ix, iy + 1, iz],
          [ix, iy - 1, iz],
          [ix, iy, iz + 1],
          [ix, iy, iz - 1],
        ];
        for (let n = 0; n < 6; n++) {
          const x2 = nbrs[n][0];
          const y2 = nbrs[n][1];
          const z2 = nbrs[n][2];
          if (x2 < 0 || x2 >= nx || y2 < 0 || y2 >= ny || z2 < 0 || z2 >= nz) continue;
          const nIdx = this._cellIndex(dims, x2, y2, z2);
          if (!visited[nIdx] && block.cells[nIdx].alive) {
            visited[nIdx] = 1;
            cellSet.add(nIdx);
            q.push(nIdx);
          }
        }
      }

      // この連結成分に属するセルだけから正確な縦マージAABB群を構築
      const boxes = [];
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;

      for (let ix = 0; ix < nx; ix++) {
        for (let iz = 0; iz < nz; iz++) {
          let iy = 0;
          while (iy < ny) {
            const idx = this._cellIndex(dims, ix, iy, iz);
            if (!cellSet.has(idx)) {
              iy++;
              continue;
            }
            const runStart = iy;
            while (iy < ny && cellSet.has(this._cellIndex(dims, ix, iy, iz))) {
              iy++;
            }
            const bMinX = minWorldX + ix * cw;
            const bMaxX = minWorldX + (ix + 1) * cw;
            const bMinY = minWorldY + runStart * ch;
            const bMaxY = minWorldY + iy * ch;
            const bMinZ = minWorldZ + iz * cd;
            const bMaxZ = minWorldZ + (iz + 1) * cd;
            boxes.push({ minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY, minZ: bMinZ, maxZ: bMaxZ });
            if (bMinX < minX) minX = bMinX;
            if (bMaxX > maxX) maxX = bMaxX;
            if (bMinY < minY) minY = bMinY;
            if (bMaxY > maxY) maxY = bMaxY;
            if (bMinZ < minZ) minZ = bMinZ;
            if (bMaxZ > maxZ) maxZ = bMaxZ;
          }
        }
      }

      components.push({
        cellSet,
        size: cellSet.size,
        boxes,
        aabb: { minX, maxX, minY, maxY, minZ, maxZ },
      });
    }

    return components;
  }

  /**
   * ワールド横断の接地・隣接BFS：
   * ステージ内の全破壊可能オブジェクト（未展開＝1塊、展開済み＝セル連結成分ごと）について
   * 不壊地形（岩盤・地面・石段・岩塔）への接続経路を6方向隣接で一斉探索し、
   * どこにも隣接せず宙に浮いた破片・構造物をすべて元の立体彫刻のまま剛体崩落させる！
   */
  _resolveWorldStructuralSupport(physics, impactDir, vfx, sound, attacker, seed = 101) {
    if (!physics) return;

    // 1. 不壊地形コライダーをアンカー基盤として収集（外周ドーム壁・天井バリア等の無関係コライダーを除外して高速化！）
    const staticBoxes = [];
    for (let i = 0; i < physics.colliders.length; i++) {
      const c = physics.colliders[i];
      if (!c.active || c.blockRef) continue;
      if (typeof c.wallGroupId === 'string' && (
        c.wallGroupId.startsWith('cavern_matched_wall_') ||
        c.wallGroupId.startsWith('cavern_dome_ceil_') ||
        c.wallGroupId === 'cavern_skylight_ceiling_barrier'
      )) continue;
      staticBoxes.push(c);
    }

    // 2. ステージ内の全有効破壊可能構造物をノード化
    const nodes = [];
    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (b.destroyed || b.isFloorTile || b.queuedForCollapse || b.isSlopedSpan) continue;

      if (!b.expanded) {
        if (!b.collider || !b.collider.active) continue;
        nodes.push({
          block: b,
          isFullBlock: true,
          cellSet: null,
          boxes: [b.collider],
          aabb: b.collider,
          isFloatingAnchor: Boolean(b.isFloatingAnchor),
        });
      } else {
        const comps = this._extractConnectedComponents(b);
        if (comps.length === 0) continue;

        // 斜め4隅の浮遊石梁（isFloatingAnchor）は最大連結塊だけ固定し、分断された破片は落下させる
        let largestIdx = -1;
        if (b.isFloatingAnchor) {
          let bestSize = -1;
          for (let cIdx = 0; cIdx < comps.length; cIdx++) {
            if (comps[cIdx].size > bestSize) {
              bestSize = comps[cIdx].size;
              largestIdx = cIdx;
            }
          }
        }

        for (let cIdx = 0; cIdx < comps.length; cIdx++) {
          const comp = comps[cIdx];
          nodes.push({
            block: b,
            isFullBlock: false,
            cellSet: comp.cellSet,
            boxes: comp.boxes,
            aabb: comp.aabb,
            isFloatingAnchor: Boolean(b.isFloatingAnchor && cIdx === largestIdx),
          });
        }
      }
    }

    const nodeCount = nodes.length;
    if (nodeCount === 0) return;

    // 3. 不壊地形に接しているノード（および浮遊アンカー）を起点にキューへ投入
    const anchored = new Uint8Array(nodeCount);
    const queue = [];

    for (let i = 0; i < nodeCount; i++) {
      const nd = nodes[i];
      if (nd.isFloatingAnchor) {
        anchored[i] = 1;
        queue.push(i);
        continue;
      }

      let touchesStatic = false;
      for (let s = 0; s < staticBoxes.length && !touchesStatic; s++) {
        const sb = staticBoxes[s];
        // まず全体AABBで高速枝刈り（底面は床スラブ厚0.42mを考慮し0.46mまで許容）
        if (!this._boxesAdjacent(nd.aabb, sb, 0.32, 0.46)) continue;
        for (let bi = 0; bi < nd.boxes.length; bi++) {
          if (this._boxesAdjacent(nd.boxes[bi], sb, 0.32, 0.46)) {
            touchesStatic = true;
            break;
          }
        }
      }

      if (touchesStatic) {
        anchored[i] = 1;
        queue.push(i);
      }
    }

    // 4. ワールド横断BFS：アンカーに繋がる隣接構造物を伝播マーク
    let qHead = 0;
    while (qHead < queue.length) {
      const curIdx = queue[qHead++];
      const cur = nodes[curIdx];

      for (let j = 0; j < nodeCount; j++) {
        if (anchored[j]) continue;
        const other = nodes[j];
        // 同一ブロック内で既に分断された連結成分同士は再結合させない
        if (other.block === cur.block) continue;
        if (!this._boxesAdjacent(cur.aabb, other.aabb, 0.32, 0.32)) continue;

        let linked = false;
        for (let a = 0; a < cur.boxes.length && !linked; a++) {
          for (let b = 0; b < other.boxes.length; b++) {
            if (this._boxesAdjacent(cur.boxes[a], other.boxes[b], 0.32, 0.32)) {
              linked = true;
              break;
            }
          }
        }
        if (linked) {
          anchored[j] = 1;
          queue.push(j);
        }
      }
    }

    // 5. 未到達（どこにも隣接せず宙に浮いた）ノードをすべて元の立体彫刻のまま剛体崩落させる！
    const dirtyBlocks = new Set();
    let cascadeIdx = 0;

    for (let i = 0; i < nodeCount; i++) {
      if (anchored[i]) continue;
      const nd = nodes[i];
      const b = nd.block;
      if (b.destroyed || b.queuedForCollapse) continue;

      const nodeSeed = ((seed + i * 67 + 17) >>> 0);
      if (nd.isFullBlock) {
        // 支えを失った未展開構造物（2層/3層床・橋・柱・頂上石梁等）を連鎖崩落キューへ登録
        b.queuedForCollapse = true;
        b.shakeTimer = 0.14;
        this.collapseQueue.push({
          block: b,
          delay: 0.03 + (cascadeIdx % 6) * 0.04,
          impactDir: impactDir ? impactDir.clone() : new THREE.Vector3(0, -1, 0),
          attacker,
          seed: nodeSeed,
        });
        cascadeIdx += 1;
      } else {
        // 穿孔で切り離された孤立破片はその場で即座に落下させ、1フレームも空中に残さない！
        this._spawnDetachedIsland(b, nd.cellSet, impactDir, vfx, sound, physics, attacker, nodeSeed, 'float');
        dirtyBlocks.add(b);
      }
    }

    for (const b of dirtyBlocks) {
      this._rebuildCarvedMesh(b);
      this._rebuildCarvedColliders(b, physics);
    }
  }

  /**
   * 柱の耐荷重破断チェック（真ん中に穴が空いたら上半分が折れて倒れる）
   */

  /**
   * 斜め大傾斜アーチ橋チェーン専用の全スパン横断・連結支持BFS
   * - 岩山・天空テラスに刺さった両端（anchorLeftEnd / anchorRightEnd）と健在な橋脚（leftPier / rightPier）を起点に、
   *   3層のうち1層でも生存している列をスパン境界を跨いでBFS走査する。
   * - 支えを失って宙に浮いたスパンや分断破片は即座に切り離して落下＆瓦礫残存させ、宙浮きを完全根絶する！
   */
  _resolveSlopedBridgeSupport(chainId, physics, impactDir, vfx, sound, attacker, seed = 101) {
    if (!chainId || !physics) return;
    const spans = [];
    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (b.isSlopedSpan && b.bridgeChainId === chainId && !b.destroyed && !b.queuedForCollapse) {
        spans.push(b);
      }
    }
    if (spans.length === 0) return;
    spans.sort((a, b) => a.chainIndex - b.chainIndex);

    const spanByIdx = new Map();
    const nxDef = 12;
    const nzDef = 5;

    // 各スパンの (ix, iz) 生存マップ（3層のうち1層でもaliveなら1）を構築
    const spanData = spans.map((sp) => {
      const nx = sp.expanded ? sp.gridDims.nx : nxDef;
      const ny = sp.expanded ? sp.gridDims.ny : 3;
      const nz = sp.expanded ? sp.gridDims.nz : nzDef;
      const colAlive = new Uint8Array(nx * nz);
      const colVisited = new Uint8Array(nx * nz);
      if (!sp.expanded) {
        colAlive.fill(1);
      } else {
        for (let iz = 0; iz < nz; iz++) {
          for (let ix = 0; ix < nx; ix++) {
            for (let iy = 0; iy < ny; iy++) {
              if (sp.cells[this._cellIndex(sp.gridDims, ix, iy, iz)].alive) {
                colAlive[iz * nx + ix] = 1;
                break;
              }
            }
          }
        }
      }
      const entry = { sp, nx, ny, nz, colAlive, colVisited };
      spanByIdx.set(sp.chainIndex, entry);
      return entry;
    });

    const isPierIntact = (pier) => Boolean(pier && !pier.destroyed && !pier.queuedForCollapse);

    // 1. アンカー起点（岩山接続端＆健在な橋脚）をBFSキューへ投入
    const queue = [];
    for (let si = 0; si < spanData.length; si++) {
      const d = spanData[si];
      const leftAnchored = d.sp.anchorLeftEnd || isPierIntact(d.sp.leftPier);
      const rightAnchored = d.sp.anchorRightEnd || isPierIntact(d.sp.rightPier);
      if (leftAnchored) {
        for (let iz = 0; iz < d.nz; iz++) {
          const ci = iz * d.nx + 0;
          if (d.colAlive[ci] && !d.colVisited[ci]) {
            d.colVisited[ci] = 1;
            queue.push([d, 0, iz]);
          }
        }
      }
      if (rightAnchored) {
        const lastX = d.nx - 1;
        for (let iz = 0; iz < d.nz; iz++) {
          const ci = iz * d.nx + lastX;
          if (d.colAlive[ci] && !d.colVisited[ci]) {
            d.colVisited[ci] = 1;
            queue.push([d, lastX, iz]);
          }
        }
      }
    }

    // 2. スパン内4近傍＋隣接スパン境界の横断BFS
    let qh = 0;
    while (qh < queue.length) {
      const [d, ix, iz] = queue[qh++];
      const nbrs = [
        [ix + 1, iz],
        [ix - 1, iz],
        [ix, iz + 1],
        [ix, iz - 1],
      ];
      for (let k = 0; k < 4; k++) {
        const nx2 = nbrs[k][0];
        const nz2 = nbrs[k][1];
        if (nx2 >= 0 && nx2 < d.nx && nz2 >= 0 && nz2 < d.nz) {
          const ci2 = nz2 * d.nx + nx2;
          if (d.colAlive[ci2] && !d.colVisited[ci2]) {
            d.colVisited[ci2] = 1;
            queue.push([d, nx2, nz2]);
          }
        }
      }
      // 左端(ix===0) → 左隣スパン(chainIndex - 1)の右端へ伝播
      if (ix === 0) {
        const prev = spanByIdx.get(d.sp.chainIndex - 1);
        if (prev && iz < prev.nz) {
          const px = prev.nx - 1;
          const pci = iz * prev.nx + px;
          if (prev.colAlive[pci] && !prev.colVisited[pci]) {
            prev.colVisited[pci] = 1;
            queue.push([prev, px, iz]);
          }
        }
      }
      // 右端(ix===nx-1) → 右隣スパン(chainIndex + 1)の左端へ伝播
      if (ix === d.nx - 1) {
        const next = spanByIdx.get(d.sp.chainIndex + 1);
        if (next && iz < next.nz) {
          const nci = iz * next.nx + 0;
          if (next.colAlive[nci] && !next.colVisited[nci]) {
            next.colVisited[nci] = 1;
            queue.push([next, 0, iz]);
          }
        }
      }
    }

    // 3. 未到達（宙に浮いた）スパン・孤立破片を即座に落下！
    for (let si = 0; si < spanData.length; si++) {
      const d = spanData[si];
      const sp = d.sp;
      if (!sp.expanded) {
        let anyVisited = false;
        for (let k = 0; k < d.colVisited.length; k++) {
          if (d.colVisited[k]) { anyVisited = true; break; }
        }
        if (!anyVisited) {
          sp.queuedForCollapse = true;
          this.collapseQueue.push({
            block: sp,
            delay: 0.03 + (si % 3) * 0.04,
            impactDir: impactDir ? impactDir.clone() : new THREE.Vector3(0, -1, 0),
            attacker,
            seed: ((seed + si * 53 + 11) >>> 0),
          });
        }
        continue;
      }

      // 展開済みスパン：未到達セルを集めて丸ごと崩落または孤立破片切り離し
      const detachedSet = new Set();
      let remainingVisitedCols = 0;
      for (let iz = 0; iz < d.nz; iz++) {
        for (let ix = 0; ix < d.nx; ix++) {
          const ci = iz * d.nx + ix;
          if (!d.colAlive[ci]) continue;
          if (d.colVisited[ci]) {
            remainingVisitedCols++;
          } else {
            for (let iy = 0; iy < d.ny; iy++) {
              const cellIdx = this._cellIndex(sp.gridDims, ix, iy, iz);
              if (sp.cells[cellIdx].alive) detachedSet.add(cellIdx);
            }
          }
        }
      }
      if (detachedSet.size === 0) continue;

      if (remainingVisitedCols === 0) {
        this._collapseBlockAsRigidBody(sp, impactDir, vfx, sound, physics, attacker, ((seed + si * 67 + 19) >>> 0));
      } else {
        this._spawnDetachedIsland(sp, detachedSet, impactDir, vfx, sound, physics, attacker, ((seed + si * 71 + 23) >>> 0), 'br_float');
        this._rebuildCarvedMesh(sp);
        this._rebuildCarvedColliders(sp, physics);
        if (vfx && vfx.wakeChunksAbove && sp.collider) {
          vfx.wakeChunksAbove(sp.collider, physics);
        }
      }
    }
  }

  _detachFloatingIslands(block, impactDir, vfx, sound, physics, attacker, seed) {
    if (!block.expanded || block.isFloorTile) return false;
    if (block.style === 'column' || block.style === 'libPillar') {
      return this._checkColumnStructuralFailure(block, impactDir, vfx, sound, physics, attacker, seed);
    }
    return false;
  }

  /**
   * オンライン同期：他プレイヤーからの地形穿孔イベントを決定論的に再現
   */
  applyRemoteCarveEvent(ev, vfx, sound, physics, attacker = null) {
    if (!ev || !ev.blockId) return false;
    const block = this.destructibleMap.get(ev.blockId);
    if (!block || block.destroyed) return false;
    const hitPoint = new THREE.Vector3(ev.hx, ev.hy, ev.hz);
    const impactDir = new THREE.Vector3(ev.dx, ev.dy, ev.dz);
    return this.damageBlock(block, ev.amount, hitPoint, impactDir, vfx, sound, physics, attacker, {
      isBeam: Boolean(ev.isBeam),
      radius: ev.radius,
      seed: ev.seed,
      isRemote: true,
      callbacks: null,
    });
  }

  /**
   * 全構造物統一の穿孔ダメージ＆着地瓦礫ダメージ入口
   */
  damageBlock(block, amount, hitPoint, impactDir, vfx, sound, physics = null, attacker = null, opts = {}) {
    if (!block || block.destroyed) return false;

    if (block.isChunk) {
      return vfx ? vfx.damageChunk(block, amount, hitPoint, impactDir, physics, sound, opts) : false;
    }

    const isBeam = Boolean(opts.isBeam);
    const seed = opts.seed !== undefined && opts.seed !== null
      ? (opts.seed >>> 0)
      : ((Math.floor((hitPoint ? hitPoint.x * 73 + hitPoint.y * 131 + hitPoint.z * 59 : 1) * 1000) & 0x7fffffff) || 17);
    const radius = typeof opts.radius === 'number'
      ? opts.radius
      : (isBeam ? 2.45 : 1.0);

    // オンライン同期配信（ローカル発火時のみ1イベントとして送信）
    if (!opts.isRemote && opts.callbacks && opts.callbacks.onTerrainCarve) {
      opts.callbacks.onTerrainCarve({
        blockId: block.blockId,
        hx: Number((hitPoint ? hitPoint.x : block.basePos.x).toFixed(3)),
        hy: Number((hitPoint ? hitPoint.y : block.basePos.y).toFixed(3)),
        hz: Number((hitPoint ? hitPoint.z : block.basePos.z).toFixed(3)),
        dx: Number((impactDir ? impactDir.x : 0).toFixed(4)),
        dy: Number((impactDir ? impactDir.y : 0).toFixed(4)),
        dz: Number((impactDir ? impactDir.z : 1).toFixed(4)),
        amount: Math.round(amount),
        radius: Number(radius.toFixed(3)),
        isBeam,
        seed,
        attackerId: attacker ? attacker.id : null,
      });
    }

    // 鍾乳石・破壊可能天井岩盤など：HPを削り切ったら即座に丸ごと真下へ落下するギミック構造物
    if (block.instantDropOnBreak) {
      const effDmg = isBeam ? Math.max(amount, block.maxHp) : amount;
      block.hp = Math.max(0, block.hp - effDmg);
      block.shakeTimer = 0.16;
      if (block.hp <= 0) {
        this._collapseBlockAsRigidBody(block, impactDir, vfx, sound, physics, attacker, seed);
        return true;
      }
      if (vfx && hitPoint) {
        vfx.spawnSparks(hitPoint, block.debrisColor, 7, 8, 0.13);
        vfx.spawnSparks(hitPoint, 0x67e8f9, 4, 7, 0.09);
      }
      return false;
    }

    this._expandToCarvableGrid(block, physics);

    const dims = block.gridDims;
    const { nx, ny, nz, cw, ch, cd } = dims;
    const rng = makeSeededRng(seed);
    const hpCenter = hitPoint || block.basePos;
    const cellDiag = Math.hypot(cw, ch, cd) * 0.5;
    const isHeavyBridge = Boolean(block.isSlopedSpan || block.style === 'cavernBridge');
    const isLayeredBridge = Boolean(block.isSlopedSpan && ny >= 2);

    // 3層斜め橋用：各(ix,iz)列ごとに衝突点へ最も近い生存層を事前決定（1発で3層同時貫通を防ぎ、少しずつ欠ける演出に！）
    let nearestLayerMap = null;
    if (isLayeredBridge) {
      nearestLayerMap = new Int8Array(nx * nz);
      nearestLayerMap.fill(-1);
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          let bestIy = -1;
          let bestD = Infinity;
          for (let iy = 0; iy < ny; iy++) {
            if (!block.cells[this._cellIndex(dims, ix, iy, iz)].alive) continue;
            const d = this._getCellWorldCenter(block, ix, iy, iz).distanceTo(hpCenter);
            if (d < bestD) {
              bestD = d;
              bestIy = iy;
            }
          }
          nearestLayerMap[iz * nx + ix] = bestIy;
        }
      }
    }

    let carvedCount = 0;
    let damagedAny = false;
    let topLayerTouched = false;
    const carvedPositions = [];

    let closestIdx = -1;
    let closestDist = Infinity;

    for (let iy = 0; iy < ny; iy++) {
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const idx = this._cellIndex(dims, ix, iy, iz);
          const cell = block.cells[idx];
          if (!cell.alive) continue;

          const cPos = this._getCellWorldCenter(block, ix, iy, iz);
          const dist = cPos.distanceTo(hpCenter);
          if (dist < closestDist) {
            closestDist = dist;
            closestIdx = idx;
          }

          // 3層橋では衝突面に最も近い生存層へフルダメージ、奥の層への貫通ダメージは18%へ減衰
          const layerMult = isLayeredBridge
            ? (nearestLayerMap[iz * nx + ix] === iy ? 1.0 : 0.18)
            : 1.0;

          if (isBeam && isHeavyBridge) {
            // 3層大石橋：エーテルフルチャージ(185)1発で表層1層が欠け、3発同じ箇所へ撃つと下層まで貫通！
            const bridgeBeamR = Math.min(radius, 2.25);
            if (dist <= bridgeBeamR + cellDiag * 0.50) {
              const coreFactor = dist <= bridgeBeamR * 0.62 + cellDiag * 0.22 ? 1.05 : 0.55;
              const beamDmg = Math.max(amount * coreFactor, coreFactor > 1.0 ? 140 : 65) * layerMult;
              cell.hp -= beamDmg;
              damagedAny = true;
              if (cell.hp <= 0) {
                cell.alive = false;
                cell.hp = 0;
                carvedCount += 1;
                carvedPositions.push(cPos);
                if (iy === ny - 1) topLayerTouched = true;
              }
            }
          } else if (isBeam) {
            const jitterR = radius * (0.86 + rng() * 0.28);
            if (dist <= jitterR + cellDiag * 0.45) {
              cell.alive = false;
              cell.hp = 0;
              carvedCount += 1;
              carvedPositions.push(cPos);
              if (iy === ny - 1) topLayerTouched = true;
            } else if (dist <= jitterR + cellDiag * 1.35) {
              cell.hp = Math.max(1, cell.hp - amount * 0.35);
              damagedAny = true;
            }
          } else {
            if (dist <= radius + cellDiag * 0.65) {
              const falloff = THREE.MathUtils.clamp(1.15 - dist / (radius + cellDiag * 0.85), 0.38, 1.0);
              cell.hp -= amount * falloff * layerMult;
              damagedAny = true;
              if (cell.hp <= 0) {
                cell.alive = false;
                cell.hp = 0;
                carvedCount += 1;
                carvedPositions.push(cPos);
                if (iy === ny - 1) topLayerTouched = true;
              }
            }
          }
        }
      }
    }

    if (carvedCount === 0 && !damagedAny && closestIdx !== -1) {
      const cell = block.cells[closestIdx];
      cell.hp -= amount;
      damagedAny = true;
      if ((isBeam && !isHeavyBridge) || cell.hp <= 0) {
        cell.alive = false;
        cell.hp = 0;
        carvedCount += 1;
        const iy = Math.floor(closestIdx / (nx * nz));
        const rem = closestIdx - iy * nx * nz;
        const iz = Math.floor(rem / nx);
        const ix = rem - iz * nx;
        carvedPositions.push(this._getCellWorldCenter(block, ix, iy, iz));
        if (iy === ny - 1) topLayerTouched = true;
      }
    }

    block.shakeTimer = 0.11;

    if (carvedCount > 0) {
      const avgPos = new THREE.Vector3();
      for (let i = 0; i < carvedPositions.length; i++) avgPos.add(carvedPositions[i]);
      avgPos.divideScalar(carvedPositions.length);

      if (vfx) {
        if (block.isFloorTile) {
          vfx.spawnPersistentDebris(avgPos, new THREE.Vector3(cw * 1.4, ch, cd * 1.4), block.debrisColor, impactDir, Math.min(10, 4 + carvedCount * 2));
        } else {
          // 提案A：橋の部分破壊で削れた破片は大きめの石材瓦礫（1.0〜1.6m）として湖上へ落ち、そのまま残存する！
          const chunkCount = isHeavyBridge
            ? Math.min(3, Math.max(1, carvedCount))
            : (isBeam ? Math.min(4, Math.max(2, Math.round(carvedCount * 0.45))) : Math.min(2, carvedCount));
          vfx.spawnWallChunks(
            avgPos,
            new THREE.Vector3(cw * 1.35, Math.min(ch * 1.25, 2.4), cd * 1.35),
            isHeavyBridge ? new THREE.Vector3((impactDir ? impactDir.x : 0) * 0.35, -0.85, (impactDir ? impactDir.z : 0) * 0.35) : impactDir,
            chunkCount,
            {
              debrisColor: block.debrisColor,
              hp: isHeavyBridge ? (CONFIG.WALL_CHUNK_HP + 18) : CONFIG.WALL_CHUNK_HP,
              canSplitFurther: isHeavyBridge,
              minScale: isHeavyBridge ? 1.02 : 0.78,
              maxScale: isHeavyBridge ? 1.62 : 1.55,
              velScale: isHeavyBridge ? 0.55 : 1.0,
              attacker,
              chunkIdPrefix: `${block.blockId}_cv_${seed}`,
              seed,
            },
            physics
          );
          vfx.spawnShockRing(
            hitPoint || avgPos,
            impactDir ? impactDir.clone().negate() : new THREE.Vector3(0, 1, 0),
            0xfde68a,
            0.3,
            isBeam ? 3.1 : 1.9,
            0.22
          );
        }
        // 提案A：本棚／積み本破壊時の装丁カラー瓦礫＆ひらひら舞うページ紙吹雪
        if (block.style === 'bookshelf' || block.style === 'bookStack') {
          const bookDebrisColors = [0x9e2a2b, 0x2a4d8f, 0x2d6a4f, 0xc7923e, 0x543420];
          const bCol = bookDebrisColors[Math.abs((seed + carvedCount * 3) | 0) % bookDebrisColors.length];
          vfx.spawnPersistentDebris(
            hitPoint || avgPos,
            new THREE.Vector3(cw * 1.1, ch * 1.0, cd * 1.1),
            bCol,
            impactDir,
            Math.min(7, 2 + carvedCount)
          );
          if (vfx.spawnLibraryPages) {
            vfx.spawnLibraryPages(hitPoint || avgPos, impactDir, isBeam ? 10 : Math.min(8, 3 + carvedCount * 2));
          }
        }
      }
      if (sound) sound.playWallShatter();

      // 1. 柱の真ん中穿孔による耐荷重破断チェック
      this._detachFloatingIslands(block, impactDir, vfx, sound, physics, attacker, ((seed + 313) >>> 0));

      // 2. 残存セルの立体彫刻パーツを再結合（質感・色味・凹凸は1枚目と完全同一）＆コライダー更新
      this._rebuildCarvedMesh(block);

      // 2-B. キューブ部分破壊の崩壊進行チェック（鍾乳石の付け根破断、または残存率しきい値到達で残骸が丸ごと落下！）
      if (!block.destroyed && (block.collapseRatio > 0 || block.collapseOnTopSevered)) {
        let aliveCount = 0;
        let topAlive = false;
        const totalCells = block.cells.length;
        const topStart = (ny - 1) * nx * nz;
        for (let ci = 0; ci < totalCells; ci++) {
          if (block.cells[ci].alive) {
            aliveCount += 1;
            if (ci >= topStart) topAlive = true;
          }
        }
        const rootBroken = block.collapseOnTopSevered && !topAlive;
        const ratioBroken = block.collapseRatio > 0 && (aliveCount / Math.max(1, totalCells)) <= block.collapseRatio;
        if (aliveCount > 0 && (rootBroken || ratioBroken)) {
          this._collapseBlockAsRigidBody(block, impactDir, vfx, sound, physics, attacker, ((seed + 409) >>> 0));
          return true;
        }
      }

      this._rebuildCarvedColliders(block, physics);

      // 2-C. 斜め大石橋チェーンの連結支持チェック（分断されて支えを失った孤立塊を1フレームも宙に残さず即落下！）
      if (physics && block.isSlopedSpan && block.bridgeChainId) {
        this._resolveSlopedBridgeSupport(block.bridgeChainId, physics, impactDir, vfx, sound, attacker, ((seed + 467) >>> 0));
      }

      // 柱など支持構造物が破壊された場合、それに紐づく斜め橋チェーンの支持を再検証
      if (block.destroyed && block.dependentBlocks && block.dependentBlocks.length > 0) {
        const affectedChains = new Set();
        for (let dIdx = 0; dIdx < block.dependentBlocks.length; dIdx++) {
          const dep = block.dependentBlocks[dIdx];
          if (!dep || dep.destroyed || dep.queuedForCollapse) continue;
          if (dep.isSlopedSpan && dep.bridgeChainId) {
            affectedChains.add(dep.bridgeChainId);
          } else {
            dep.queuedForCollapse = true;
            this.collapseQueue.push({
              block: dep,
              delay: 0.06 + dIdx * 0.05,
              impactDir: impactDir ? impactDir.clone() : new THREE.Vector3(0, -1, 0),
              attacker,
              seed: ((seed + 613 + dIdx * 29) >>> 0),
            });
          }
        }
        if (physics) {
          for (const cid of affectedChains) {
            this._resolveSlopedBridgeSupport(cid, physics, impactDir, vfx, sound, attacker, ((seed + 619) >>> 0));
          }
        }
      }

      // 3. ワールド横断の接地・隣接BFSを実行し、どこにも隣接していない孤立破片・上層構造物をすべて自動落下！
      if (physics) {
        const wakeBox = {
          minX: avgPos.x - radius - 0.8,
          maxX: avgPos.x + radius + 0.8,
          minY: avgPos.y - 1.2,
          maxY: avgPos.y + 1.2,
          minZ: avgPos.z - radius - 0.8,
          maxZ: avgPos.z + radius + 0.8,
        };
        if (vfx && vfx.wakeChunksAbove) vfx.wakeChunksAbove(wakeBox, physics);
        this._resolveWorldStructuralSupport(physics, impactDir, vfx, sound, attacker, ((seed + 521) >>> 0));
      }
      return true;
    }

    // まだ穴が開いていない被弾時は質感・色を一切変えず、微揺れと石火花だけでフィードバック
    if (vfx && hitPoint) {
      vfx.spawnSparks(hitPoint, block.debrisColor, 6, 7, 0.13);
    }
    return false;
  }

  /**
   * 支持喪失した別構造物（頂上石梁など）を元の立体彫刻のまま剛体崩落させる
   */
  _collapseBlockAsRigidBody(block, impactDir, vfx, sound, physics, attacker, seed = 101) {
    if (block.destroyed) return;
    block.hp = 0;
    block.destroyed = true;
    block.queuedForCollapse = false;

    if (block.collider) block.collider.active = false;
    if (block.cellColliders.length > 0 && physics) {
      for (let i = 0; i < block.cellColliders.length; i++) {
        physics.removeBox(block.cellColliders[i]);
      }
      block.cellColliders.length = 0;
    }
    block.mesh.visible = false;
    block.mesh.position.copy(block.basePos);

    if (vfx) {
      const geoToFall = block.carvedGeometry ? block.carvedGeometry.clone() : block.baseGeometry;
      const ownGeo = Boolean(block.carvedGeometry);
      vfx.spawnFallingStructure(
        geoToFall,
        block.basePos.clone(),
        block.size.clone(),
        impactDir,
        {
          isColumn: block.style === 'column',
          ownGeometry: ownGeo,
          hp: block.style === 'beam' ? CONFIG.FALLING_COLUMN_HP : CONFIG.WALL_CHUNK_HP + 15,
          debrisColor: block.debrisColor,
          canSplitFurther: !block.instantDropOnBreak && !block.shatterOnImpact,
          shatterOnImpact: block.shatterOnImpact,
          shatterToRubble: block.shatterToRubble,
          rubbleCount: block.rubbleCount || 7,
          crushDamage: block.crushDamage,
          dropStraight: block.dropStraight,
          rotationY: block.yaw || 0,
          attacker,
          chunkId: `${block.blockId}_col_${seed}`,
          seed,
        },
        physics
      );
      vfx.spawnPersistentDebris(block.basePos, block.size, block.debrisColor, impactDir, 4);
      if (block.style === 'bookshelf' || block.style === 'bookStack') {
        const bookDebrisColors = [0x9e2a2b, 0x2a4d8f, 0x2d6a4f, 0xc7923e];
        vfx.spawnPersistentDebris(block.basePos, block.size, bookDebrisColors[seed % bookDebrisColors.length], impactDir, 5);
        if (vfx.spawnLibraryPages) {
          vfx.spawnLibraryPages(block.basePos, impactDir, 12);
        }
      }
    }
    if (sound) sound.playWallShatter();

    if (block.dependentBlocks && block.dependentBlocks.length > 0) {
      const affectedChains = new Set();
      for (let dIdx = 0; dIdx < block.dependentBlocks.length; dIdx++) {
        const dep = block.dependentBlocks[dIdx];
        if (!dep || dep.destroyed || dep.queuedForCollapse) continue;
        if (dep.isSlopedSpan && dep.bridgeChainId) {
          affectedChains.add(dep.bridgeChainId);
        } else {
          dep.queuedForCollapse = true;
          this.collapseQueue.push({
            block: dep,
            delay: 0.06 + dIdx * 0.05,
            impactDir: impactDir ? impactDir.clone() : new THREE.Vector3(0, -1, 0),
            attacker,
            seed: ((seed + 811 + dIdx * 31) >>> 0),
          });
        }
      }
      if (physics) {
        for (const cid of affectedChains) {
          this._resolveSlopedBridgeSupport(cid, physics, impactDir, vfx, sound, attacker, ((seed + 823) >>> 0));
        }
      }
    }
    if (physics) {
      if (vfx && vfx.wakeChunksAbove) vfx.wakeChunksAbove(block.collider, physics);
      if (block.isSlopedSpan && block.bridgeChainId) {
        this._resolveSlopedBridgeSupport(block.bridgeChainId, physics, impactDir, vfx, sound, attacker, ((seed + 89) >>> 0));
      } else if (!block.isFloatingAnchor) {
        this._resolveWorldStructuralSupport(physics, impactDir, vfx, sound, attacker, ((seed + 77) >>> 0));
      }
    }
  }

  _scheduleUnsupportedAbove(brokenBlock, impactDir, physics, attacker = null, seed = 101) {
    const brokenBox = brokenBlock.collider;
    const eps = 0.35;

    for (let i = 0; i < this.destructibles.length; i++) {
      const candidate = this.destructibles[i];
      if (candidate === brokenBlock || candidate.destroyed || candidate.queuedForCollapse || !candidate.canCollapse) continue;
      const cBox = candidate.collider;

      if (Math.abs(cBox.minY - brokenBox.maxY) > eps) continue;
      const overlapX = Math.min(cBox.maxX, brokenBox.maxX) - Math.max(cBox.minX, brokenBox.minX);
      const overlapZ = Math.min(cBox.maxZ, brokenBox.maxZ) - Math.max(cBox.minZ, brokenBox.minZ);
      if (overlapX <= 0.2 || overlapZ <= 0.2) continue;

      if (!physics.hasSupportUnder(cBox, candidate)) {
        candidate.queuedForCollapse = true;
        candidate.shakeTimer = 0.18;
        this.collapseQueue.push({
          block: candidate,
          delay: 0.09,
          impactDir: impactDir ? impactDir.clone() : new THREE.Vector3(0, -1, 0),
          attacker,
          seed: ((seed + i * 37) >>> 0),
        });
      }
    }
  }


  /**
   * 爆裂Q（極大爆裂）専用・提案A：衝撃波の広がりに連動した「波紋状・更地崩壊」
   * - 破壊不能地形（addPhysicsOnly*）には一切触れず、半径内の破壊可能オブジェクト＆既存瓦礫チャンクのみ根こそぎ更地化する。
   * - 爆心から外側へ 0.00〜0.26 秒かけてドドドドッと外向きに薙ぎ倒し、フレーム負荷も分散させる。
   */
  razeDestructiblesInRadius(center, radius, vfx, sound, physics = null, attacker = null, opts = {}) {
    const baseSeed = opts.seed || 701;
    const targets = [];

    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (!b || b.destroyed || b.queuedForCollapse) continue;
      const box = b.collider;
      let dist;
      if (box) {
        const cx = THREE.MathUtils.clamp(center.x, box.minX, box.maxX);
        const cy = THREE.MathUtils.clamp(center.y, box.minY, box.maxY);
        const cz = THREE.MathUtils.clamp(center.z, box.minZ, box.maxZ);
        dist = Math.hypot(center.x - cx, center.y - cy, center.z - cz);
      } else {
        dist = b.basePos.distanceTo(center);
      }
      if (dist <= radius) {
        targets.push({ block: b, dist, idx: i });
      }
    }

    // 爆心に近い順へソートして衝撃波の波紋と完全同期
    targets.sort((a, b) => a.dist - b.dist);

    const affectedChains = new Set();
    let flyingBodyBudget = this._quality === 'low' ? 4 : (this._quality === 'medium' ? 7 : 10);

    for (let t = 0; t < targets.length; t++) {
      const { block: b, dist, idx } = targets[t];
      b.queuedForCollapse = true;
      b.shakeTimer = 0.22;
      if (b.isSlopedSpan && b.bridgeChainId) {
        affectedChains.add(b.bridgeChainId);
      }
      if (b.dependentBlocks && b.dependentBlocks.length > 0) {
        for (let d = 0; d < b.dependentBlocks.length; d++) {
          const dep = b.dependentBlocks[d];
          if (dep && dep.isSlopedSpan && dep.bridgeChainId) {
            affectedChains.add(dep.bridgeChainId);
          }
        }
      }

      const outVec = new THREE.Vector3(b.basePos.x - center.x, 0.45, b.basePos.z - center.z);
      if (outVec.lengthSq() < 0.01) outVec.set(1, 0.5, 0);
      outVec.normalize();

      // 爆心から外側へ 0.00〜0.45 秒の広域波紋遅延（衝撃波＆地響きと完全シンクロ！）
      const waveDelay = THREE.MathUtils.clamp((dist / Math.max(1.0, radius)) * 0.45, 0.0, 0.45);
      const useFlyingBody = !b.isFloorTile && flyingBodyBudget > 0;
      if (useFlyingBody) flyingBodyBudget -= 1;

      this.collapseQueue.push({
        block: b,
        delay: waveDelay,
        impactDir: outVec,
        attacker,
        seed: ((baseSeed + idx * 53 + t * 17) >>> 0),
        isRaze: true,
        useFlyingBody,
        playSound: t % 4 === 0,
        isFinalRazeWave: t === targets.length - 1,
        affectedChains: t === targets.length - 1 ? Array.from(affectedChains) : null,
        razeCenter: center.clone(),
        razeRadius: radius,
      });
    }

    // すでに地面や湖へ落ちていた瓦礫チャンクも半径内をすべて粉砕撤去して完全な更地に！
    if (vfx && vfx.fallingChunks && vfx.fallingChunks.length > 0) {
      for (let i = vfx.fallingChunks.length - 1; i >= 0; i--) {
        const ch = vfx.fallingChunks[i];
        if (!ch || ch.destroyed) continue;
        if (ch.mesh.position.distanceTo(center) <= radius + 2.0) {
          const cPos = ch.mesh.position.clone();
          const cSize = ch.size ? ch.size.clone() : new THREE.Vector3(1.2, 1.2, 1.2);
          const cCol = ch.debrisColor || 0x525d61;
          const outDir = new THREE.Vector3().subVectors(cPos, center);
          if (outDir.lengthSq() < 0.01) outDir.set(0, 1, 0);
          else outDir.normalize();

          ch.destroyed = true;
          if (ch.collider && physics) {
            physics.removeBox(ch.collider);
            ch.collider = null;
          }
          vfx.scene.remove(ch.mesh);
          if (ch.ownGeometry && ch.mesh.geometry) ch.mesh.geometry.dispose();
          if (ch.mat) ch.mat.dispose();
          vfx.fallingChunks.splice(i, 1);

          vfx.spawnPersistentDebris(cPos, cSize.multiplyScalar(0.5), cCol, outDir, 3);
        }
      }
    }

    // 範囲内の静止済み小石瓦礫も外向きに吹き飛ばす
    if (vfx && vfx.wakeChunksAbove && physics) {
      vfx.wakeChunksAbove({
        minX: center.x - radius,
        maxX: center.x + radius,
        minY: center.y - radius,
        maxY: center.y + radius,
        minZ: center.z - radius,
        maxZ: center.z + radius,
      }, physics);
    }
  }

  /**
   * 更地化波紋キューの1ブロック処理：コライダー全撤去＋外向き豪快飛散（破片残存なし）
   */
  _razeSingleBlock(item, vfx, sound, physics) {
    const block = item.block;
    if (!block || block.destroyed) return;

    block.hp = 0;
    block.destroyed = true;
    block.queuedForCollapse = false;

    if (block.collider) block.collider.active = false;
    if (block.cellColliders && block.cellColliders.length > 0 && physics) {
      for (let i = 0; i < block.cellColliders.length; i++) {
        physics.removeBox(block.cellColliders[i]);
      }
      block.cellColliders.length = 0;
    }
    block.mesh.visible = false;
    block.mesh.position.copy(block.basePos);
    if (block.lanterns && block.lanterns.length > 0) {
      for (let li = 0; li < block.lanterns.length; li++) {
        block.lanterns[li].group.visible = false;
      }
    }

    const impactDir = item.impactDir || new THREE.Vector3(0, 1, 0);
    if (vfx) {
      if (item.useFlyingBody) {
        // 主要建物は外向きに薙ぎ倒され、着弾で瓦礫を残さず粉砕消滅（爽快感と更地化の両立！）
        const geoToFall = block.carvedGeometry ? block.carvedGeometry.clone() : block.baseGeometry;
        const ownGeo = Boolean(block.carvedGeometry);
        const ch = vfx.spawnFallingStructure(
          geoToFall,
          block.basePos.clone(),
          block.size.clone(),
          impactDir,
          {
            isColumn: block.style === 'column',
            ownGeometry: ownGeo,
            hp: 40,
            debrisColor: block.debrisColor,
            canSplitFurther: false,
            shatterOnImpact: true,
            shatterToRubble: false,
            crushDamage: 0,
            dropStraight: false,
            rotationY: block.yaw || 0,
            attacker: item.attacker,
            chunkId: `${block.blockId}_raze_${item.seed}`,
            seed: item.seed,
          },
          physics
        );
        if (ch && ch.vel) {
          ch.vel.copy(impactDir).multiplyScalar(14.5);
          ch.vel.y = Math.max(ch.vel.y, 6.5);
        }
      }
      vfx.spawnPersistentDebris(block.basePos, block.size, block.debrisColor, impactDir, item.useFlyingBody ? 4 : 3);
      vfx.spawnSparks(block.basePos, 0xfb923c, 4, 12, 0.14, 10);
      if (block.style === 'bookshelf' || block.style === 'bookStack') {
        if (vfx.spawnLibraryPages) vfx.spawnLibraryPages(block.basePos, impactDir, 8);
      }
    }
    if (item.playSound && sound) {
      sound.playWallShatter();
    }

    // 波紋の最終ブロック処理時に1回だけ周辺構造物の支持チェックを実行（外縁での宙浮き防止）
    if (item.isFinalRazeWave && physics) {
      if (item.affectedChains && item.affectedChains.length > 0) {
        for (let ci = 0; ci < item.affectedChains.length; ci++) {
          this._resolveSlopedBridgeSupport(
            item.affectedChains[ci],
            physics,
            impactDir,
            vfx,
            sound,
            item.attacker,
            ((item.seed + 311 + ci * 19) >>> 0)
          );
        }
      }
      this._resolveWorldStructuralSupport(physics, impactDir, vfx, sound, item.attacker, ((item.seed + 419) >>> 0));
    }
  }

  damageBlocksInRadius(center, radius, amount, vfx, sound, physics = null, attacker = null, opts = {}) {
    let soundPlayed = false;
    const baseSeed = opts.seed || 501;

    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (b.destroyed) continue;
      const box = b.collider;
      const cx = THREE.MathUtils.clamp(center.x, box.minX, box.maxX);
      const cy = THREE.MathUtils.clamp(center.y, box.minY, box.maxY);
      const cz = THREE.MathUtils.clamp(center.z, box.minZ, box.maxZ);
      const dist = Math.hypot(center.x - cx, center.y - cy, center.z - cz);

      if (dist <= radius) {
        const pushDir = new THREE.Vector3(b.basePos.x - center.x, 0.35, b.basePos.z - center.z).normalize();
        const broken = this.damageBlock(
          b,
          amount,
          center,
          pushDir,
          vfx,
          soundPlayed ? null : sound,
          physics,
          attacker,
          {
            isBeam: Boolean(opts.isBeam),
            radius: opts.carveRadius || Math.min(2.6, radius * 0.72),
            seed: ((baseSeed + i * 43) >>> 0),
            isRemote: Boolean(opts.isRemote),
            callbacks: opts.callbacks || null,
          }
        );
        if (broken) soundPlayed = true;
      }
    }

    if (vfx && vfx.fallingChunks.length > 0) {
      for (let i = vfx.fallingChunks.length - 1; i >= 0; i--) {
        const ch = vfx.fallingChunks[i];
        if (!ch.settled || ch.destroyed) continue;
        if (ch.mesh.position.distanceTo(center) <= radius + 1.5) {
          const pushDir = new THREE.Vector3().subVectors(ch.mesh.position, center).normalize();
          vfx.damageChunk(ch, amount, ch.mesh.position, pushDir, physics, soundPlayed ? null : sound, {
            isRemote: Boolean(opts.isRemote),
            seed: ((baseSeed + i * 19) >>> 0),
            callbacks: opts.callbacks || null,
          });
        }
      }
    }
  }

  resetDestructibles(physics = null) {
    this.collapseQueue.length = 0;
    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (b.cellColliders.length > 0 && physics) {
        for (let k = 0; k < b.cellColliders.length; k++) {
          physics.removeBox(b.cellColliders[k]);
        }
        b.cellColliders.length = 0;
      }
      if (b.carvedGeometry) {
        b.carvedGeometry.dispose();
        b.carvedGeometry = null;
      }
      b.expanded = false;
      b.gridDims = null;
      b.cells = null;
      b.destroyed = false;
      b.queuedForCollapse = false;
      b.hp = b.maxHp;
      b.shakeTimer = 0;
      b.collider.active = true;
      b.mesh.geometry = b.baseGeometry;
      b.mesh.visible = true;
      b.mesh.position.copy(b.basePos);
      b.mesh.rotation.y = b.yaw || 0;
      b.mat.color.setRGB(1, 1, 1);
      if (b.isSlopedSpan) {
        b.leftPier = b.origLeftPier || null;
        b.rightPier = b.origRightPier || null;
      }
      if (b.lanterns && b.lanterns.length > 0) {
        for (let li = 0; li < b.lanterns.length; li++) {
          b.lanterns[li].group.visible = true;
        }
      }
    }
  }

  update(dt, elapsed, physics = null, fighters = [], vfx = null, sound = null) {
    for (let i = 0; i < this.animatedLights.length; i++) {
      const item = this.animatedLights[i];
      item.light.intensity =
        item.baseIntensity +
        Math.sin(elapsed * 9.5 + item.phase) * 2.5 +
        Math.cos(elapsed * 17.3 + item.phase) * 1.2;
    }

    for (let i = 0; i < this.animatedMeshes.length; i++) {
      const item = this.animatedMeshes[i];
      const s = 0.92 + Math.sin(elapsed * 12 + item.phase) * 0.12;
      item.mesh.scale.set(s, 0.9 + Math.cos(elapsed * 15 + item.phase) * 0.16, s);
      item.outer.rotation.y = elapsed * 2.2 + item.phase;
    }
    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (b.destroyed || !b.lanterns || b.lanterns.length === 0) continue;
      for (let li = 0; li < b.lanterns.length; li++) {
        const lt = b.lanterns[li];
        if (!lt.group.visible) continue;
        const p = 0.94 + Math.sin(elapsed * 10 + lt.phase) * 0.10;
        lt.core.scale.set(p, 0.92 + Math.cos(elapsed * 12 + lt.phase) * 0.14, p);
        lt.outer.rotation.y = elapsed * 2.0 + lt.phase;
      }
    }

    if (this.dustPoints) {
      this.dustPoints.rotation.y = elapsed * 0.014;
      this.dustPoints.position.y = Math.sin(elapsed * 0.45) * 0.4;
    }

    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (!b.destroyed && b.shakeTimer > 0) {
        b.shakeTimer = Math.max(0, b.shakeTimer - dt);
        const mag = b.shakeTimer * 0.65;
        b.mesh.position.set(
          b.basePos.x + (Math.random() - 0.5) * mag,
          b.basePos.y + (Math.random() - 0.5) * mag,
          b.basePos.z + (Math.random() - 0.5) * mag
        );
        if (b.shakeTimer === 0) b.mesh.position.copy(b.basePos);
      }
    }

    // 先に全キューの遅延時間を減算し、更地波紋キューは1フレーム最大7個ずつ順方向（内→外）へ処理して60fpsを維持
    for (let i = 0; i < this.collapseQueue.length; i++) {
      this.collapseQueue[i].delay -= dt;
    }
    let razeBudget = 8;
    for (let i = 0; i < this.collapseQueue.length; ) {
      const item = this.collapseQueue[i];
      if (item.delay <= 0) {
        if (item.isRaze) {
          if (razeBudget <= 0) {
            i++;
            continue;
          }
          razeBudget -= 1;
          this.collapseQueue.splice(i, 1);
          this._razeSingleBlock(item, vfx, sound, physics);
        } else {
          this.collapseQueue.splice(i, 1);
          if (!item.block.destroyed) {
            this._collapseBlockAsRigidBody(item.block, item.impactDir, vfx, sound, physics, item.attacker, item.seed);
          }
        }
      } else {
        i++;
      }
    }
  }

  setQuality(level = 'high') {
    this._quality = level;
  }

  dispose(scene) {
    for (let i = 0; i < this.destructibles.length; i++) {
      const b = this.destructibles[i];
      if (b.carvedGeometry) b.carvedGeometry.dispose();
      if (b.ownsBaseGeometry && b.baseGeometry) b.baseGeometry.dispose();
      if (b.mat) b.mat.dispose();
    }
    scene.remove(this.group);
    this.animatedLights.length = 0;
    this.animatedMeshes.length = 0;
    this.destructibles.length = 0;
    this.destructibleMap.clear();
    this.collapseQueue.length = 0;
  }
}
