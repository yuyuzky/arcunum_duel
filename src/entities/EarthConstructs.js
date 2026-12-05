import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors } from './FighterVisuals.js';
import { mergeOrientedBoxesToGeometry, appendCrackSegments, hash3 } from '../stages/VoxelSculptor.js';

function isSameTeam(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(a.team && a.team !== 'solo' && a.team === b.team);
}

const EARTH_STONE_PAL = [0x4c4743, 0x5c554e, 0x3e3a37, 0x675f57, 0x34302d, 0x544e48];

/**
 * Q 岩壁隆起の1柱分：案② 角度付き天然岩塊＋鋸歯状頂点＋根元岩スカート＋ジグザグY字分岐亀裂
 */
function buildEarthPillarMesh(height, width, depth, theme, seed, pillarIndex = 0) {
  const cols = getThemeColors(theme);
  const stoneBoxes = [];
  const runeBoxes = [];

  // 1. 中心を貫く暗めのコア岩（ひび割れの奥に暗い陰影を作る）
  stoneBoxes.push({
    x: 0,
    y: -height * 0.04,
    z: 0,
    w: width * 0.76,
    h: height * 0.84,
    d: depth * 0.76,
    color: 0x2c2825,
    ao: 0.76,
    rx: (hash3(seed, 1, 2) - 0.5) * 0.14,
    ry: (hash3(seed, 2, 3) - 0.5) * 0.22,
    rz: (hash3(seed, 3, 4) - 0.5) * 0.12,
  });

  // 2. 不規則に傾いた大小の岩塊を積み重ね、うねりのある天然岩壁を形成
  const layers = 6;
  const segH = (height * 0.88) / layers;
  for (let i = 0; i < layers; i++) {
    const baseY = -height * 0.5 + segH * (i + 0.5);
    const n1 = hash3(seed + i * 3.1, i * 5.7, 1.9);
    const n2 = hash3(seed + i * 4.3, i * 2.9, 6.1);
    const n3 = hash3(seed + i * 2.7, i * 6.3, 9.4);

    // 1段につき前後・左右へずらした2〜3個の角度付き岩塊を重ねてゴツゴツ感を強調
    const chunksInLayer = i === 0 ? 3 : 2;
    for (let k = 0; k < chunksInLayer; k++) {
      const nk = hash3(seed, i * 11 + k * 7, 3.3);
      const nk2 = hash3(seed, i * 13 + k * 5, 8.2);
      const topTaper = 1.04 - (i / layers) * 0.24;
      const spreadX = (k === 0 ? -0.22 : (k === 1 ? 0.22 : 0)) * width + (nk - 0.5) * 0.22;
      const spreadZ = (k === 0 ? 0.16 : (k === 1 ? -0.16 : (nk2 - 0.5) * 0.28)) * depth;
      const colHex = EARTH_STONE_PAL[Math.floor((nk + n1 * 0.5) * EARTH_STONE_PAL.length) % EARTH_STONE_PAL.length];

      stoneBoxes.push({
        x: spreadX,
        y: baseY + (nk2 - 0.5) * 0.18,
        z: spreadZ,
        w: width * (0.68 + nk * 0.34) * topTaper,
        h: segH * (1.05 + n2 * 0.34),
        d: depth * (0.68 + nk2 * 0.34) * topTaper,
        color: colHex,
        ao: 0.78 + (i / layers) * 0.26,
        rx: (n1 - 0.5) * 0.38,
        ry: (nk - 0.5) * 0.65,
        rz: (n3 - 0.5) * 0.32,
      });
    }
  }

  // 3. 上端のギザギザ鋸歯状ピーク（鋭く斜めに突き出た2本の岩角）
  for (let t = 0; t < 2; t++) {
    const nt = hash3(seed, t * 7.3, 14.1);
    const nt2 = hash3(seed, t * 3.9, 17.6);
    const tipH = 0.65 + nt * 0.55;
    stoneBoxes.push({
      x: (t === 0 ? -0.24 : 0.24) * width + (nt - 0.5) * 0.18,
      y: height * 0.42 + tipH * 0.24,
      z: (nt2 - 0.5) * depth * 0.36,
      w: width * (0.42 + nt * 0.18),
      h: tipH,
      d: depth * (0.42 + nt2 * 0.18),
      color: EARTH_STONE_PAL[(t + Math.abs(pillarIndex)) % EARTH_STONE_PAL.length],
      ao: 1.04,
      rx: (nt - 0.5) * 0.52,
      ry: (nt2 - 0.5) * 0.9,
      rz: (t === 0 ? 0.24 : -0.24) + (nt - 0.5) * 0.2,
    });
  }

  // 4. 地中から突き破ってめくれ上がった根元岩スカート（前後・側面）
  for (let s = 0; s < 4; s++) {
    const ang = (s / 4) * Math.PI * 2 + hash3(seed, s, 21.3) * 0.7;
    const ns = hash3(seed, s * 5.1, 25.7);
    stoneBoxes.push({
      x: Math.cos(ang) * width * 0.54,
      y: -height * 0.5 + 0.34 + ns * 0.24,
      z: Math.sin(ang) * depth * 0.54,
      w: 0.52 + ns * 0.28,
      h: 0.62 + ns * 0.34,
      d: 0.46 + ns * 0.26,
      color: EARTH_STONE_PAL[(s + 2) % EARTH_STONE_PAL.length],
      ao: 0.82,
      rx: Math.sin(ang) * 0.42,
      ry: ang,
      rz: -Math.cos(ang) * 0.42,
    });
  }

  // 5. 不規則ジグザグY字分岐亀裂（前面・背面から根元→斜め上へ駆け上がる）
  for (const faceSign of [-1, 1]) {
    const faceZ = faceSign * (depth * 0.52);
    const pts = [];
    const steps = 6;
    let curX = (hash3(seed, faceSign, 31.1) - 0.5) * width * 0.45;
    for (let s = 0; s <= steps; s++) {
      const fy = -height * 0.46 + (s / steps) * (height * 0.86);
      curX = THREE.MathUtils.clamp(
        curX + (hash3(seed + faceSign * 9, s * 4.3, 33.7) - 0.5) * width * 0.58,
        -width * 0.42,
        width * 0.42
      );
      const fz = faceZ + (hash3(seed, s * 2.9, faceSign) - 0.5) * 0.14;
      pts.push([curX, fy, fz]);
    }
    appendCrackSegments(runeBoxes, pts, 0.082, 0.082, 0xffffff, true);

    // 途中2箇所からY字分岐する支流亀裂
    for (const bIdx of [2, 4]) {
      const origin = pts[bIdx];
      const sideDir = (bIdx + faceSign) % 2 === 0 ? 1 : -1;
      const midPt = [
        origin[0] + sideDir * (0.24 + hash3(seed, bIdx, 41.2) * 0.24),
        origin[1] + 0.32 + hash3(seed, bIdx, 43.8) * 0.25,
        origin[2] + (hash3(seed, bIdx, 46.1) - 0.5) * 0.1,
      ];
      const endPt = [
        midPt[0] + sideDir * 0.22,
        midPt[1] + 0.36,
        midPt[2] - faceSign * 0.06,
      ];
      appendCrackSegments(runeBoxes, [origin, midPt, endPt], 0.062, 0.062, 0xffffff, true);
    }
  }

  const group = new THREE.Group();
  const stoneGeo = mergeOrientedBoxesToGeometry(stoneBoxes);
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.06,
  });
  const stoneMesh = new THREE.Mesh(stoneGeo, stoneMat);
  stoneMesh.castShadow = true;
  stoneMesh.receiveShadow = true;
  group.add(stoneMesh);

  const runeGeo = mergeOrientedBoxesToGeometry(runeBoxes);
  const runeMat = new THREE.MeshBasicMaterial({
    color: cols.mid,
    transparent: true,
    opacity: 0.80,
  });
  const runeMesh = new THREE.Mesh(runeGeo, runeMat);
  group.add(runeMesh);

  return { group, stoneGeo, stoneMat, runeGeo, runeMat };
}

/**
 * E 地割れ岩棘（攻撃専用・コライダーなし）：
 * 案② 進行方向へ蛇行・Y字分岐するジグザグ地割れ発光 ＋ 斜め前傾した大小4〜5本の鋭利な岩牙クラスタ
 */
function buildQuakeSpikeCluster(theme, seed) {
  const cols = getThemeColors(theme);
  const stoneBoxes = [];
  const runeBoxes = [];
  const n1 = hash3(seed, 1.3, 4.7);
  const n2 = hash3(seed, 7.1, 2.3);
  const mainH = 2.55 + n1 * 1.05;

  // 1. 地面を蛇行しながら前へ裂けるジグザグ地割れ亀裂（+Z方向へ進行）
  const mainCrack = [
    [(n1 - 0.5) * 0.35, 0.05, -1.15],
    [(n2 - 0.5) * 0.55, 0.06, -0.52],
    [-(n1 - 0.5) * 0.52, 0.07, 0.06],
    [(n2 - 0.5) * 0.60, 0.06, 0.62],
    [(n1 - 0.5) * 0.38, 0.05, 1.22],
  ];
  appendCrackSegments(runeBoxes, mainCrack, 0.17, 0.07, 0xffffff, false);

  // 左右へY字分岐する地面の細かい亀裂
  appendCrackSegments(runeBoxes, [
    mainCrack[1],
    [mainCrack[1][0] - 0.58, 0.05, mainCrack[1][2] + 0.28],
    [mainCrack[1][0] - 0.98, 0.04, mainCrack[1][2] + 0.54],
  ], 0.10, 0.055, 0xffffff, true);
  appendCrackSegments(runeBoxes, [
    mainCrack[2],
    [mainCrack[2][0] + 0.62, 0.05, mainCrack[2][2] + 0.34],
    [mainCrack[2][0] + 1.04, 0.04, mainCrack[2][2] + 0.62],
  ], 0.10, 0.055, 0xffffff, true);

  // 2. 地面からめくれ上がった破片スカート（根元）
  for (let r = 0; r < 4; r++) {
    const nr = hash3(seed, r * 4.7, 9.2);
    const side = r % 2 === 0 ? -1 : 1;
    stoneBoxes.push({
      x: side * (0.55 + nr * 0.36),
      y: 0.22 + nr * 0.18,
      z: (r < 2 ? -0.35 : 0.35) + (nr - 0.5) * 0.3,
      w: 0.48 + nr * 0.26,
      h: 0.38 + nr * 0.22,
      d: 0.54 + nr * 0.28,
      color: EARTH_STONE_PAL[(r + Math.floor(seed)) % EARTH_STONE_PAL.length],
      ao: 0.82,
      rx: (nr - 0.5) * 0.55,
      ry: (nr - 0.5) * 0.85,
      rz: -side * (0.45 + nr * 0.25),
    });
  }

  // 3. 中央の主岩牙（前傾しつつ先細る角度付き鋭利スパイク）
  const mainTiltX = 0.22 + n2 * 0.14;
  const mainTiltZ = (n1 - 0.5) * 0.22;
  const tiers = 4;
  for (let t = 0; t < tiers; t++) {
    const frac = t / tiers;
    const segLen = mainH / tiers;
    const cy = segLen * (t + 0.5);
    const cz = Math.sin(mainTiltX) * cy;
    const cx = -Math.sin(mainTiltZ) * cy;
    const tw = (0.98 - frac * 0.72) * (0.88 + n2 * 0.22);
    const td = (1.06 - frac * 0.76) * (0.9 + n1 * 0.2);

    stoneBoxes.push({
      x: cx,
      y: cy,
      z: cz,
      w: tw,
      h: segLen * 1.18,
      d: td,
      color: EARTH_STONE_PAL[(t + Math.floor(seed)) % EARTH_STONE_PAL.length],
      ao: 0.84 + frac * 0.24,
      rx: mainTiltX + (hash3(seed, t, 12.1) - 0.5) * 0.12,
      ry: (n1 - 0.5) * 0.55 + t * 0.18,
      rz: mainTiltZ,
    });
  }

  // 主岩牙の側面を根元から駆け上がるジグザグ発光亀裂
  appendCrackSegments(runeBoxes, [
    [0.0, 0.12, -0.35],
    [0.24, mainH * 0.28, -0.18],
    [-0.16, mainH * 0.54, 0.14],
    [0.12, mainH * 0.78, 0.36],
  ], 0.085, 0.085, 0xffffff, true);

  // 4. 左右・後方に非対称に突き出す大小3〜4本の鋭利な副岩牙（斜め放射状）
  const fangSpecs = [
    { ox: -0.68, oz: -0.12, h: 1.45 + n2 * 0.65, rx: 0.28, rz: 0.36 },
    { ox: 0.72, oz: 0.18, h: 1.35 + n1 * 0.7, rx: 0.24, rz: -0.38 },
    { ox: -0.28, oz: -0.62, h: 1.15 + hash3(seed, 3, 8) * 0.55, rx: -0.18, rz: 0.22 },
    { ox: 0.36, oz: 0.56, h: 1.05 + hash3(seed, 5, 4) * 0.5, rx: 0.42, rz: -0.24 },
  ];
  fangSpecs.forEach((fs, idx) => {
    const nf = hash3(seed, idx * 6.1, 19.3);
    stoneBoxes.push({
      x: fs.ox,
      y: fs.h * 0.44,
      z: fs.oz,
      w: 0.46 + nf * 0.2,
      h: fs.h,
      d: 0.48 + nf * 0.22,
      color: EARTH_STONE_PAL[(idx + 1 + Math.floor(seed * 3)) % EARTH_STONE_PAL.length],
      ao: 0.9,
      rx: fs.rx,
      ry: (nf - 0.5) * 0.9,
      rz: fs.rz,
    });
    // 先端の尖った岩穂
    stoneBoxes.push({
      x: fs.ox - Math.sin(fs.rz) * fs.h * 0.46,
      y: fs.h * 0.88,
      z: fs.oz + Math.sin(fs.rx) * fs.h * 0.46,
      w: 0.22,
      h: fs.h * 0.44,
      d: 0.24,
      color: EARTH_STONE_PAL[(idx + 3) % EARTH_STONE_PAL.length],
      ao: 1.04,
      rx: fs.rx * 1.1,
      ry: nf * 1.2,
      rz: fs.rz * 1.1,
    });
    if (idx < 2) {
      appendCrackSegments(runeBoxes, [
        [fs.ox * 0.7, 0.12, fs.oz],
        [fs.ox, fs.h * 0.48, fs.oz + 0.14],
        [fs.ox * 1.08, fs.h * 0.76, fs.oz + 0.26],
      ], 0.065, 0.065, 0xffffff, true);
    }
  });

  const group = new THREE.Group();
  const stoneGeo = mergeOrientedBoxesToGeometry(stoneBoxes);
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.06,
  });
  const stoneMesh = new THREE.Mesh(stoneGeo, stoneMat);
  stoneMesh.castShadow = true;
  stoneMesh.receiveShadow = true;
  group.add(stoneMesh);

  const runeGeo = mergeOrientedBoxesToGeometry(runeBoxes);
  const runeMat = new THREE.MeshBasicMaterial({
    color: cols.mid,
    transparent: true,
    opacity: 0.96,
  });
  const runeMesh = new THREE.Mesh(runeGeo, runeMat);
  group.add(runeMesh);

  return { group, stoneGeo, stoneMat, runeGeo, runeMat };
}

export class EarthConstructManager {
  constructor(scene) {
    this.scene = scene;
    /** @type {Array<object>} */
    this.walls = [];
    /** @type {Array<object>} */
    this.fissures = [];
    /** @type {Array<object>} */
    this.spikes = [];
    this._wallSeq = 1;
    this._pulseTime = 0;
  }

  clear(physics = null) {
    for (let i = this.walls.length - 1; i >= 0; i--) {
      this._disposeWall(this.walls[i], physics);
    }
    this.walls.length = 0;

    for (let i = this.spikes.length - 1; i >= 0; i--) {
      this._disposeSpike(this.spikes[i]);
    }
    this.spikes.length = 0;
    this.fissures.length = 0;
  }

  findWallById(wallId) {
    if (!wallId) return null;
    for (let i = 0; i < this.walls.length; i++) {
      if (this.walls[i].wallId === wallId) return this.walls[i];
    }
    return null;
  }

  _disposeWall(wall, physics) {
    if (!wall) return;
    wall.destroyed = true;
    if (physics && wall.colliders) {
      for (let i = 0; i < wall.colliders.length; i++) {
        physics.removeBox(wall.colliders[i]);
      }
      wall.colliders.length = 0;
    }
    if (wall.root) {
      this.scene.remove(wall.root);
    }
    if (wall.parts) {
      for (let i = 0; i < wall.parts.length; i++) {
        const pt = wall.parts[i];
        if (pt.stoneGeo) pt.stoneGeo.dispose();
        if (pt.stoneMat) pt.stoneMat.dispose();
        if (pt.runeGeo) pt.runeGeo.dispose();
        if (pt.runeMat) pt.runeMat.dispose();
      }
      wall.parts.length = 0;
    }
  }

  _disposeSpike(sp) {
    if (!sp) return;
    this.scene.remove(sp.group);
    if (sp.stoneGeo) sp.stoneGeo.dispose();
    if (sp.stoneMat) sp.stoneMat.dispose();
    if (sp.runeGeo) sp.runeGeo.dispose();
    if (sp.runeMat) sp.runeMat.dispose();
  }

  /**
   * Qキー：岩壁隆起（攻防両用・通常3発／チャージ1発破壊・角度付き天然岩壁＋被弾段階脈動）
   */
  spawnEarthWall(owner, groundOrigin, forwardDir, physics, fighters, vfx, sound, callbacks, opts = {}) {
    const ownerId = owner ? owner.id : 'unknown';
    const theme = owner?.theme || 'blue';
    const cols = getThemeColors(theme);
    const seed = opts.seed || Math.floor(Math.random() * 999999) + 1;
    const wallId = opts.wallId || `ew_${ownerId}_${this._wallSeq++}_${seed}`;

    // 同プレイヤーの同時設置上限（最大2枚）を超えたら最古の岩壁を砕く
    const ownedWalls = this.walls.filter((w) => !w.destroyed && w.ownerId === ownerId);
    while (ownedWalls.length >= CONFIG.EARTH_WALL_MAX_PER_OWNER) {
      const oldest = ownedWalls.shift();
      this._shatterWall(oldest, new THREE.Vector3(0, 1, 0), physics, vfx, null);
    }

    const fwd = new THREE.Vector3(forwardDir.x, 0, forwardDir.z);
    if (fwd.lengthSq() < 0.001) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
    const wallYaw = Math.atan2(fwd.x, fwd.z);

    const centerX = groundOrigin.x + fwd.x * CONFIG.EARTH_WALL_FORWARD_DIST;
    const centerZ = groundOrigin.z + fwd.z * CONFIG.EARTH_WALL_FORWARD_DIST;

    let baseY = groundOrigin.y;
    if (physics) {
      const sampled = physics.getSurfaceHeightUnder(centerX, groundOrigin.y + 2.4, centerZ);
      if (sampled > groundOrigin.y - 3.0) {
        baseY = sampled;
      }
    }

    const wallH = CONFIG.EARTH_WALL_HEIGHT;
    const colW = 1.24;
    const colD = 1.24;
    const spacing = 1.12;

    const root = new THREE.Group();
    const wall = {
      wallId,
      owner,
      ownerId,
      theme,
      isEarthWall: true,
      isChunk: false,
      destroyed: false,
      hitsRemaining: CONFIG.EARTH_WALL_NORMAL_HITS,
      maxHits: CONFIG.EARTH_WALL_NORMAL_HITS,
      life: CONFIG.EARTH_WALL_DURATION,
      riseTimer: 0,
      shakeTimer: 0,
      baseCenter: new THREE.Vector3(centerX, baseY + wallH * 0.5, centerZ),
      root,
      parts: [],
      colliders: [],
    };

    for (let i = -2; i <= 2; i++) {
      const px = centerX + right.x * (i * spacing);
      const pz = centerZ + right.z * (i * spacing);
      const hJitter = (hash3(seed, i * 4.1, 7.2) - 0.5) * 0.14;
      const hScale = (i === 0 ? 1.06 : (Math.abs(i) === 1 ? 0.98 : 0.84)) + hJitter;
      const pH = wallH * hScale;

      const part = buildEarthPillarMesh(pH, colW * 1.06, colD * 1.06, theme, seed + (i + 3) * 17, i);
      part.group.position.set(px, baseY + pH * 0.5, pz);
      part.group.rotation.y = wallYaw + (hash3(seed, i, 13.7) - 0.5) * 0.24;
      root.add(part.group);
      wall.parts.push({ ...part, baseY: baseY + pH * 0.5, height: pH, x: px, z: pz });

      if (physics) {
        const box = physics.addBox(px, baseY + pH * 0.5, pz, colW, pH, colD, true, wall, wallId);
        wall.colliders.push(box);
      }
    }

    root.position.y = -wallH;
    this.scene.add(root);
    this.walls.push(wall);

    // 隆起時の攻撃判定（22ダメ＋打ち上げ）＆スタック防止押し出し
    if (fighters && fighters.length > 0) {
      const hitSet = new Set();
      for (let c = 0; c < wall.colliders.length; c++) {
        const box = wall.colliders[c];
        for (let fi = 0; fi < fighters.length; fi++) {
          const f = fighters[fi];
          if (!f || f.hp <= 0 || hitSet.has(f.id)) continue;
          const r = CONFIG.FIGHTER_RADIUS + 0.42;
          const fh = f.isSliding ? CONFIG.SLIDE_HEIGHT : CONFIG.STAND_HEIGHT;
          const overlaps =
            f.position.x + r > box.minX &&
            f.position.x - r < box.maxX &&
            f.position.z + r > box.minZ &&
            f.position.z - r < box.maxZ &&
            f.position.y + fh > box.minY - 0.3 &&
            f.position.y < box.maxY + 0.3;

          if (overlaps && !isSameTeam(owner, f)) {
            hitSet.add(f.id);
            const pushVec = fwd.clone().multiplyScalar(8.5);
            pushVec.y = 13.5;
            f.receiveMagicDamage(
              owner,
              CONFIG.EARTH_WALL_DAMAGE,
              pushVec,
              f.getCenterPosition(),
              vfx,
              sound,
              callbacks,
              true
            );
          }
        }
        if (physics) {
          physics.pushFightersOutOfBox(box, fighters);
        }
      }
    }

    if (vfx) {
      const up = new THREE.Vector3(0, 1, 0);
      // 岩壁出現位置の二重衝撃波＋土砂噴出
      vfx.spawnShockRing(new THREE.Vector3(centerX, baseY + 0.25, centerZ), up, cols.mid, 0.55, 4.9, 0.34);
      vfx.spawnShockRing(new THREE.Vector3(centerX, baseY + 0.4, centerZ), up, cols.core, 0.35, 3.2, 0.24);
      vfx.spawnPersistentDebris(new THREE.Vector3(centerX, baseY + 0.85, centerZ), new THREE.Vector3(4.8, 1.1, 2.2), 0x5c554e, up, 11);
      // 発動者の足元にも重い踏み込み衝撃波＋砂塵
      vfx.spawnShockRing(new THREE.Vector3(groundOrigin.x, groundOrigin.y + 0.16, groundOrigin.z), up, cols.mid, 0.32, 3.1, 0.26);
      vfx.spawnPersistentDebris(new THREE.Vector3(groundOrigin.x, groundOrigin.y + 0.3, groundOrigin.z), new THREE.Vector3(1.8, 0.4, 1.8), 0x4c4743, up, 5);
    }
    if (sound) sound.playEarthWallRise();

    if (!opts.isRemote && callbacks && callbacks.onEarthWallSpawn) {
      callbacks.onEarthWallSpawn({
        wallId,
        ox: Number(groundOrigin.x.toFixed(3)),
        oy: Number(groundOrigin.y.toFixed(3)),
        oz: Number(groundOrigin.z.toFixed(3)),
        dx: Number(fwd.x.toFixed(4)),
        dz: Number(fwd.z.toFixed(4)),
        seed,
      });
    }

    return wall;
  }

  /**
   * 岩壁へのダメージ処理：
   * - チャージ攻撃（蒼穹RMB飛翔レーザー／岩RMB岩拳突撃）は1発で即粉砕
   * - 通常攻撃（LMB弾／E追尾弾）は3発で破壊
   * - 提案A：被弾段階（残2→残1）に応じて石のコントラストと亀裂発光を段階強化
   */
  damageEarthWall(wall, isChargeAttack, hitPoint, impactDir, physics, vfx, sound, opts = {}) {
    if (!wall || wall.destroyed) return false;

    const dmgHits = isChargeAttack ? wall.hitsRemaining : 1;
    wall.hitsRemaining = Math.max(0, wall.hitsRemaining - dmgHits);
    wall.shakeTimer = 0.16;

    if (!opts.isRemote && opts.callbacks && opts.callbacks.onEarthWallHit) {
      opts.callbacks.onEarthWallHit({
        wallId: wall.wallId,
        isCharge: Boolean(isChargeAttack),
        hx: Number((hitPoint ? hitPoint.x : wall.baseCenter.x).toFixed(3)),
        hy: Number((hitPoint ? hitPoint.y : wall.baseCenter.y).toFixed(3)),
        hz: Number((hitPoint ? hitPoint.z : wall.baseCenter.z).toFixed(3)),
        dx: Number((impactDir ? impactDir.x : 0).toFixed(4)),
        dy: Number((impactDir ? impactDir.y : 0).toFixed(4)),
        dz: Number((impactDir ? impactDir.z : 1).toFixed(4)),
      });
    }

    if (wall.hitsRemaining <= 0) {
      this._shatterWall(wall, impactDir, physics, vfx, sound);
      return true;
    }

    // 提案A：被弾ごとに石肌を少し暗くしてコントラストを高め、亀裂発光を強く際立たせる
    const cols = getThemeColors(wall.theme);
    const dmgRatio = 1 - wall.hitsRemaining / wall.maxHits;
    const midCol = new THREE.Color(cols.mid);
    const coreCol = new THREE.Color(cols.core);
    const targetRuneCol = midCol.lerp(coreCol, dmgRatio * 0.85);

    for (let i = 0; i < wall.parts.length; i++) {
      const shade = 1.0 - dmgRatio * 0.28;
      wall.parts[i].stoneMat.color.setRGB(shade, shade, shade);
      wall.parts[i].runeMat.color.copy(targetRuneCol);
      wall.parts[i].runeMat.opacity = Math.min(1.0, 0.82 + dmgRatio * 0.22);
    }
    if (vfx && hitPoint) {
      vfx.spawnSparks(hitPoint, cols.spark, 12, 9, 0.12);
    }
    if (sound) sound.playGuardBlock();
    return false;
  }

  _shatterWall(wall, impactDir, physics, vfx, sound) {
    if (!wall || wall.destroyed) return;
    const center = wall.baseCenter.clone();
    const cols = getThemeColors(wall.theme);
    const oldBoxes = wall.colliders.map((b) => ({ ...b }));

    this._disposeWall(wall, physics);
    const idx = this.walls.indexOf(wall);
    if (idx !== -1) this.walls.splice(idx, 1);

    if (vfx) {
      if (physics && vfx.wakeChunksAbove) {
        for (let i = 0; i < oldBoxes.length; i++) {
          vfx.wakeChunksAbove(oldBoxes[i], physics);
        }
      }
      vfx.spawnWallChunks(
        center,
        new THREE.Vector3(4.2, 3.2, 1.8),
        impactDir || new THREE.Vector3(0, 1, 0),
        4,
        { debrisColor: 0x5c554e, hp: CONFIG.WALL_CHUNK_HP * 0.65, canSplitFurther: false },
        physics
      );
      vfx.spawnShockRing(center, impactDir ? impactDir.clone().negate() : new THREE.Vector3(0, 1, 0), cols.mid, 0.4, 3.8, 0.28);
      vfx.spawnSparks(center, cols.spark, 18, 12, 0.14);
    }
    if (sound) sound.playWallShatter();
  }

  /**
   * Eキー：地割れ岩棘（攻撃専用・地面に沿って前方へ進行・崖で停止・即消滅）
   */
  spawnQuakeFissure(owner, startPos, forwardDir, vfx, sound, callbacks, opts = {}) {
    const fwd = new THREE.Vector3(forwardDir.x, 0, forwardDir.z);
    if (fwd.lengthSq() < 0.001) fwd.set(0, 0, -1);
    fwd.normalize();

    const seed = opts.seed || Math.floor(Math.random() * 999999) + 1;
    const theme = owner?.theme || 'blue';
    const cols = getThemeColors(theme);

    this.fissures.push({
      owner,
      theme,
      pos: startPos.clone().addScaledVector(fwd, 1.45),
      dir: fwd,
      traveled: 0,
      maxRange: CONFIG.EARTH_QUAKE_RANGE,
      speed: CONFIG.EARTH_QUAKE_SPEED,
      spikeAccum: 1.75, // 1本目を即生成
      spikeCount: 0,
      seed,
      hitFighterIds: new Set(),
      isRemote: Boolean(opts.isRemote),
    });

    // 発動者の足元から走る二重衝撃波＆跳ね上がる小石・砂塵バースト
    if (vfx) {
      const up = new THREE.Vector3(0, 1, 0);
      vfx.spawnShockRing(new THREE.Vector3(startPos.x, startPos.y + 0.18, startPos.z), up, cols.mid, 0.4, 4.2, 0.30);
      vfx.spawnShockRing(new THREE.Vector3(startPos.x, startPos.y + 0.28, startPos.z), up, cols.core, 0.25, 2.7, 0.22);
      vfx.spawnPersistentDebris(new THREE.Vector3(startPos.x, startPos.y + 0.4, startPos.z), new THREE.Vector3(2.4, 0.5, 2.4), 0x5c554e, up, 8);
    }
    if (sound) sound.playQuakeSpike();

    if (!opts.isRemote && callbacks && callbacks.onQuakeSpawn) {
      callbacks.onQuakeSpawn({
        ox: Number(startPos.x.toFixed(3)),
        oy: Number(startPos.y.toFixed(3)),
        oz: Number(startPos.z.toFixed(3)),
        dx: Number(fwd.x.toFixed(4)),
        dz: Number(fwd.z.toFixed(4)),
        seed,
      });
    }
  }

  update(dt, physics, fighters, vfx, sound, callbacks) {
    this._pulseTime += dt;

    // 1. 岩壁の隆起アニメ・被弾微揺れ・提案A「残り1発の砕けかけ脈動」・自然崩壊
    const tmpMid = new THREE.Color();
    const tmpWhite = new THREE.Color(0xffffff);

    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      if (w.destroyed) {
        this.walls.splice(i, 1);
        continue;
      }

      if (w.riseTimer < CONFIG.EARTH_WALL_RISE_TIME) {
        w.riseTimer = Math.min(CONFIG.EARTH_WALL_RISE_TIME, w.riseTimer + dt);
        const t = w.riseTimer / CONFIG.EARTH_WALL_RISE_TIME;
        const easeOut = 1 - Math.pow(1 - t, 3);
        w.root.position.y = -CONFIG.EARTH_WALL_HEIGHT * (1 - easeOut);
      } else {
        w.root.position.y = 0;
      }

      // 提案A：残り1発（hitsRemaining === 1）になった岩壁は亀裂が高速脈動＋微細振動して破壊寸前を直感通知
      if (w.hitsRemaining === 1) {
        const cols = getThemeColors(w.theme);
        const pulse = 0.5 + 0.5 * Math.sin(this._pulseTime * 22.0 + i * 1.7);
        tmpMid.setHex(cols.mid).lerp(tmpWhite, 0.35 + pulse * 0.65);
        for (let p = 0; p < w.parts.length; p++) {
          w.parts[p].runeMat.color.copy(tmpMid);
          w.parts[p].runeMat.opacity = 0.85 + pulse * 0.15;
        }
        if (w.shakeTimer <= 0) {
          w.root.position.x = (Math.random() - 0.5) * 0.045;
          w.root.position.z = (Math.random() - 0.5) * 0.045;
        }
      }

      if (w.shakeTimer > 0) {
        w.shakeTimer = Math.max(0, w.shakeTimer - dt);
        const mag = w.shakeTimer * 0.78;
        w.root.position.x = (Math.random() - 0.5) * mag;
        w.root.position.z = (Math.random() - 0.5) * mag;
        if (w.shakeTimer === 0 && w.hitsRemaining > 1) {
          w.root.position.x = 0;
          w.root.position.z = 0;
        }
      }

      w.life -= dt;
      if (w.life <= 0) {
        this._shatterWall(w, new THREE.Vector3(0, 1, 0), physics, vfx, null);
      }
    }

    // 2. 地割れ岩棘（前方進行・段差追従・崖停止・ヒット判定）
    for (let i = this.fissures.length - 1; i >= 0; i--) {
      const fis = this.fissures[i];
      const step = fis.speed * dt;
      const prevPos = fis.pos.clone();
      const nextX = prevPos.x + fis.dir.x * step;
      const nextZ = prevPos.z + fis.dir.z * step;

      if (physics) {
        const wallCheck = physics.raycast(
          new THREE.Vector3(prevPos.x, prevPos.y + 0.85, prevPos.z),
          fis.dir,
          step + 0.55
        );
        if (wallCheck && wallCheck.distance <= step + 0.45) {
          this.fissures.splice(i, 1);
          continue;
        }

        const groundY = physics.getSurfaceHeightUnder(nextX, prevPos.y + CONFIG.EARTH_QUAKE_STEP_MAX, nextZ);
        if (groundY <= -13.5 || Math.abs(groundY - prevPos.y) > CONFIG.EARTH_QUAKE_STEP_MAX) {
          this.fissures.splice(i, 1);
          continue;
        }
        fis.pos.set(nextX, groundY, nextZ);
      } else {
        fis.pos.set(nextX, prevPos.y, nextZ);
      }

      fis.traveled += step;
      fis.spikeAccum += step;

      if (fis.spikeAccum >= 1.75) {
        fis.spikeAccum = 0;
        fis.spikeCount += 1;
        const sp = buildQuakeSpikeCluster(fis.theme, fis.seed + fis.spikeCount * 23);
        sp.group.position.set(fis.pos.x, fis.pos.y, fis.pos.z);
        sp.group.rotation.y = Math.atan2(fis.dir.x, fis.dir.z);
        sp.group.scale.set(1, 0.08, 1);
        this.scene.add(sp.group);
        this.spikes.push({
          ...sp,
          pos: fis.pos.clone(),
          theme: fis.theme,
          age: 0,
          maxLife: CONFIG.EARTH_QUAKE_SPIKE_LIFE,
        });

        const cols = getThemeColors(fis.theme);
        if (vfx) {
          vfx.spawnSparks(new THREE.Vector3(fis.pos.x, fis.pos.y + 0.45, fis.pos.z), cols.spark, 6, 8, 0.11);
        }
        // 地割れ発動直後の近距離噴出（1〜3本目）に合わせて自機カメラへ短い余韻振動を伝える
        if (fis.owner && fis.owner.isLocalPlayer && fis.spikeCount <= 3 && callbacks && callbacks.onGroundThud) {
          callbacks.onGroundThud(0.14 - fis.spikeCount * 0.03);
        }
      }

      if (fighters && fighters.length > 0) {
        for (let fi = 0; fi < fighters.length; fi++) {
          const target = fighters[fi];
          if (!target || target.hp <= 0 || isSameTeam(fis.owner, target)) continue;
          if (fis.hitFighterIds.has(target.id)) continue;

          const dx = target.position.x - fis.pos.x;
          const dz = target.position.z - fis.pos.z;
          const dy = target.position.y - fis.pos.y;
          if (dx * dx + dz * dz <= 2.35 * 2.35 && dy >= -0.9 && dy <= 3.4) {
            fis.hitFighterIds.add(target.id);
            const push = fis.dir.clone().multiplyScalar(10.0);
            push.y = 11.8;
            target.receiveMagicDamage(
              fis.owner,
              CONFIG.EARTH_QUAKE_DAMAGE,
              push,
              target.getCenterPosition(),
              vfx,
              sound,
              callbacks,
              true
            );
          }
        }
      }

      if (fis.traveled >= fis.maxRange) {
        this.fissures.splice(i, 1);
      }
    }

    // 3. 噴出した岩棘の高速隆起 → 0.65秒で即消滅＆小石飛散
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const sp = this.spikes[i];
      sp.age += dt;
      const t = sp.age / sp.maxLife;
      if (t < 0.18) {
        const rise = t / 0.18;
        sp.group.scale.set(1, 0.15 + rise * 0.95, 1);
      } else if (t < 0.72) {
        sp.group.scale.set(1, 1.1, 1);
      } else {
        const shrink = Math.max(0.01, 1 - (t - 0.72) / 0.28);
        sp.group.scale.set(shrink, shrink * 1.1, shrink);
      }

      if (sp.age >= sp.maxLife) {
        if (vfx) {
          vfx.spawnPersistentDebris(
            new THREE.Vector3(sp.pos.x, sp.pos.y + 0.9, sp.pos.z),
            new THREE.Vector3(1.1, 1.2, 1.1),
            0x5c554e,
            new THREE.Vector3(0, 1, 0),
            3
          );
        }
        this._disposeSpike(sp);
        this.spikes.splice(i, 1);
      }
    }
  }
}
