import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors } from './FighterVisuals.js';
import { getWindStreakTexture, getWindWispTexture, getIceCrystalTexture } from '../core/TextureFactory.js';
import { mergeOrientedBoxesToGeometry, appendCrackSegments, hash3 } from '../stages/VoxelSculptor.js';

function closestPointBetweenSegments(p1, q1, p2, q2) {
  const d1 = new THREE.Vector3().subVectors(q1, p1);
  const d2 = new THREE.Vector3().subVectors(q2, p2);
  const r = new THREE.Vector3().subVectors(p1, p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);

  let s = 0;
  let t = 0;
  const EPS = 1e-6;

  if (a <= EPS && e <= EPS) {
    return { dist: p1.distanceTo(p2), midpoint: p1.clone().lerp(p2, 0.5) };
  }
  if (a <= EPS) {
    t = THREE.MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = d1.dot(r);
    if (e <= EPS) {
      s = THREE.MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }

  const c1 = p1.clone().addScaledVector(d1, s);
  const c2 = p2.clone().addScaledVector(d2, t);
  return { dist: c1.distanceTo(c2), midpoint: c1.clone().lerp(c2, 0.5) };
}

function distancePointToSegment(point, segStart, segEnd) {
  const ab = new THREE.Vector3().subVectors(segEnd, segStart);
  const lenSq = ab.lengthSq();
  if (lenSq < 1e-6) return { dist: point.distanceTo(segStart), t: 0, closest: segStart.clone() };
  const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(point, segStart).dot(ab) / lenSq, 0, 1);
  const closest = segStart.clone().addScaledVector(ab, t);
  return { dist: point.distanceTo(closest), t, closest };
}

function isSameTeam(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(a.team && a.team !== 'solo' && a.team === b.team);
}

// 通常弾（炎の魔導弾）用の共有ジオメトリ
const FLAME_CORE_GEO = new THREE.OctahedronGeometry(0.19, 0);
FLAME_CORE_GEO.scale(0.95, 0.95, 1.85);

const FLAME_INNER_CONE_GEO = new THREE.ConeGeometry(0.28, 1.05, 6);
FLAME_INNER_CONE_GEO.rotateX(-Math.PI * 0.5);

const FLAME_OUTER_TAIL_GEO = new THREE.ConeGeometry(0.42, 1.65, 7);
FLAME_OUTER_TAIL_GEO.rotateX(-Math.PI * 0.5);

const FLAME_AURA_SHELL_GEO = new THREE.IcosahedronGeometry(0.36, 0);
const FLAME_TONGUE_GEO = new THREE.ConeGeometry(0.11, 0.58, 4);
FLAME_TONGUE_GEO.rotateX(-Math.PI * 0.5);

// 飛翔チャージレーザー用の単位長シリンダー＆先端スピアヘッド（スケールで長さを動的更新）
const BEAM_UNIT_CORE_GEO = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
BEAM_UNIT_CORE_GEO.rotateX(Math.PI * 0.5);
const BEAM_UNIT_AURA_GEO = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
BEAM_UNIT_AURA_GEO.rotateX(Math.PI * 0.5);
const BEAM_HEAD_GEO = new THREE.OctahedronGeometry(1, 1);
const BEAM_RING_GEO = new THREE.TorusGeometry(1, 0.14, 6, 14);


// 岩属性LMB（巨大岩塊）：案② 角度付き多面体ロック造形（約30パーツ・3バリエーション）＋不規則ジグザグ枝分かれ亀裂
const BOULDER_STONE_PAL = [0x4c4743, 0x5c554e, 0x3e3a37, 0x686058, 0x322e2b, 0x554f48];

function buildJaggedBoulderVariant(variantIdx) {
  const seed = 11.7 + variantIdx * 29.3;
  const stoneBoxes = [];
  const runeBoxes = [];

  // 1. 中心の暗めコア（割れ目の奥から覗く影）
  stoneBoxes.push({
    x: 0, y: 0, z: 0, w: 1.18, h: 1.12, d: 1.16,
    color: 0x2a2623, ao: 0.78,
    rx: 0.35 + variantIdx * 0.4, ry: 0.52, rz: 0.28,
  });

  // 2. 黄金比球面配置で大小不揃いの斜め岩片を28個重ね、角のないゴツゴツ多面体岩塊を彫刻
  const facetCount = 28;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < facetCount; i++) {
    const t = (i + 0.5) / facetCount;
    const y = 1 - 2 * t;
    const radAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i + variantIdx * 1.9;
    const nx = Math.cos(theta) * radAtY;
    const ny = y;
    const nz = Math.sin(theta) * radAtY;

    const n1 = hash3(seed, i * 2.1, 1.3);
    const n2 = hash3(seed, i * 3.7, 5.9);
    const n3 = hash3(seed, i * 1.9, 8.7);

    // 凹凸の強弱：一部は深く窪ませて割れ目が通る谷間を作り、一部は鋭く張り出させる
    const radialDist = 0.42 + n1 * 0.34;
    const bw = 0.46 + n2 * 0.46;
    const bh = 0.42 + n3 * 0.44;
    const bd = 0.44 + hash3(seed, i, 12.4) * 0.44;
    const colHex = BOULDER_STONE_PAL[Math.floor(n2 * BOULDER_STONE_PAL.length) % BOULDER_STONE_PAL.length];

    stoneBoxes.push({
      x: nx * radialDist,
      y: ny * radialDist,
      z: nz * radialDist,
      w: bw,
      h: bh,
      d: bd,
      color: colHex,
      ao: 0.8 + n1 * 0.28,
      rx: (n1 - 0.5) * 1.65,
      ry: (n2 - 0.5) * 1.65,
      rz: (n3 - 0.5) * 1.65,
    });
  }

  // 3. 岩のくぼみを縫って折れ曲がりながら枝分かれする不規則ジグザグ発光亀裂（4本の脈＋分岐）
  const crackDirSeeds = [
    [0.0, 0.2, 1.0],
    [1.0, -0.15, -0.3],
    [-0.9, 0.25, -0.4],
    [0.15, 0.95, -0.25],
  ];
  for (let c = 0; c < crackDirSeeds.length; c++) {
    const baseAxis = new THREE.Vector3(...crackDirSeeds[c]).normalize();
    const upRef = Math.abs(baseAxis.y) > 0.85 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const tanA = new THREE.Vector3().crossVectors(baseAxis, upRef).normalize();
    const tanB = new THREE.Vector3().crossVectors(baseAxis, tanA).normalize();

    const mainPts = [];
    const steps = 6;
    let latA = (hash3(seed, c, 2.1) - 0.5) * 0.4;
    let latB = (hash3(seed, c, 3.7) - 0.5) * 0.4;
    for (let s = 0; s <= steps; s++) {
      const ang = -1.25 + (s / steps) * 2.5;
      latA += (hash3(seed + c * 5, s, 4.1) - 0.5) * 0.42;
      latB += (hash3(seed + c * 7, s, 6.3) - 0.5) * 0.42;
      const pVec = baseAxis.clone().multiplyScalar(Math.cos(ang))
        .addScaledVector(tanA, Math.sin(ang) + latA * 0.45)
        .addScaledVector(tanB, latB * 0.55)
        .normalize()
        .multiplyScalar(0.87 + hash3(seed, c, s) * 0.08);
      mainPts.push([pVec.x, pVec.y, pVec.z]);
    }
    appendCrackSegments(runeBoxes, mainPts, 0.085, 0.085, 0xffffff, false);

    // 途中からY字に枝分かれする支流亀裂
    const bIdx = 2 + (c % 2);
    const bStart = new THREE.Vector3(...mainPts[bIdx]);
    const bDir = tanB.clone().multiplyScalar(c % 2 === 0 ? 1 : -1).addScaledVector(tanA, 0.35).normalize();
    const bMid = bStart.clone().addScaledVector(bDir, 0.34).normalize().multiplyScalar(0.88);
    const bEnd = bMid.clone().addScaledVector(bDir, 0.28).addScaledVector(baseAxis, -0.18).normalize().multiplyScalar(0.84);
    appendCrackSegments(runeBoxes, [
      [bStart.x, bStart.y, bStart.z],
      [bMid.x, bMid.y, bMid.z],
      [bEnd.x, bEnd.y, bEnd.z],
    ], 0.068, 0.068, 0xffffff, true);
  }

  return {
    stoneGeo: mergeOrientedBoxesToGeometry(stoneBoxes),
    runeGeo: mergeOrientedBoxesToGeometry(runeBoxes),
  };
}

const BOULDER_VARIANTS = [
  buildJaggedBoulderVariant(0),
  buildJaggedBoulderVariant(1),
  buildJaggedBoulderVariant(2),
];


// 森属性（FOREST）矢用の共有ボクセルジオメトリ（木の矢柄＋鋭利な矢じり＋葉の矢羽）
const FOREST_ARROW_SHAFT_GEO = mergeOrientedBoxesToGeometry([
  // 細身の木製矢柄（+Zが進行方向）
  { x: 0, y: 0, z: -0.08, w: 0.065, h: 0.065, d: 1.48, color: 0x6b4423, ao: 0.96 },
  { x: 0, y: 0, z: 0.42, w: 0.095, h: 0.095, d: 0.14, color: 0x3b6e35, ao: 1.0 },
  // 葉の矢羽（後方4枚）
  { x: 0.08, y: 0.0, z: -0.68, w: 0.14, h: 0.025, d: 0.34, color: 0x4ade80, ao: 1.02, ry: -0.22 },
  { x: -0.08, y: 0.0, z: -0.68, w: 0.14, h: 0.025, d: 0.34, color: 0x22c55e, ao: 0.98, ry: 0.22 },
  { x: 0.0, y: 0.08, z: -0.68, w: 0.025, h: 0.14, d: 0.34, color: 0x4ade80, ao: 1.04, rx: 0.22 },
  { x: 0.0, y: -0.08, z: -0.68, w: 0.025, h: 0.14, d: 0.34, color: 0x16a34a, ao: 0.92, rx: -0.22 },
]);
const FOREST_ARROW_TIP_GEO = mergeOrientedBoxesToGeometry([
  { x: 0, y: 0, z: 0.66, w: 0.14, h: 0.14, d: 0.26, color: 0xffffff, ao: 1.0, rz: Math.PI * 0.25 },
  { x: 0, y: 0, z: 0.84, w: 0.08, h: 0.08, d: 0.18, color: 0xffffff, ao: 1.0, rz: Math.PI * 0.25 },
]);
// 高速矢のスピード感演出用：先端風圧コーン＋後方へ動的に伸びる2層ストリーク尾（単位長 1.0）
const FOREST_ARROW_WIND_CONE_GEO = new THREE.ConeGeometry(0.22, 1.45, 6, 1, true);
FOREST_ARROW_WIND_CONE_GEO.rotateX(Math.PI * 0.5);
const FOREST_ARROW_STREAK_CORE_GEO = new THREE.CylinderGeometry(0.032, 0.004, 1.0, 6, 1, true);
FOREST_ARROW_STREAK_CORE_GEO.rotateX(Math.PI * 0.5);
const FOREST_ARROW_STREAK_OUTER_GEO = new THREE.CylinderGeometry(0.105, 0.01, 1.0, 7, 1, true);
FOREST_ARROW_STREAK_OUTER_GEO.rotateX(Math.PI * 0.5);


// 風属性LMB（疾風弾）：固形物ゼロ＆高視認性の極薄交差気流リボン（RGBA 4成分端フェード）
function buildWindShotAirRibbonGeometry() {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const planes = [
    { roll: 0, width: 0.48, length: 1.65, zOff: 0.0 },
    { roll: 0.92, width: 0.40, length: 1.50, zOff: -0.06 },
    { roll: -0.92, width: 0.40, length: 1.50, zOff: -0.06 },
  ];
  const segsZ = 8;

  for (let pIdx = 0; pIdx < planes.length; pIdx++) {
    const pl = planes[pIdx];
    const cosR = Math.cos(pl.roll);
    const sinR = Math.sin(pl.roll);
    const baseVert = positions.length / 3;

    for (let iz = 0; iz <= segsZ; iz++) {
      const v = iz / segsZ; // 0 = 後端(-Z), 1 = 先端(+Z)
      const z = (v - 0.52) * pl.length + pl.zOff;
      const widthEnv = Math.sin(Math.pow(v, 0.70) * Math.PI);
      const halfW = pl.width * 0.5 * widthEnv;
      const longFade = Math.sin(Math.pow(v, 0.78) * Math.PI);
      const centerAlpha = Math.pow(Math.max(0, longFade), 0.58);

      const cols3 = [
        { lat: -halfW, u: 0.0, a: 0.0 },
        { lat: 0.0,    u: 0.5, a: centerAlpha },
        { lat: halfW,  u: 1.0, a: 0.0 },
      ];
      for (let c = 0; c < 3; c++) {
        const lx = cols3[c].lat * cosR;
        const ly = cols3[c].lat * sinR;
        positions.push(lx, ly, z);
        uvs.push(cols3[c].u, v * 1.4);
        colors.push(1.0, 1.0, 1.0, cols3[c].a);
      }
    }

    for (let iz = 0; iz < segsZ; iz++) {
      const r0 = baseVert + iz * 3;
      const r1 = baseVert + (iz + 1) * 3;
      indices.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
      indices.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

// 風属性RMB（横広三日月風刃）：プラスチック板ゼロ＆高視認性の極薄UV曲面ブレード（RGBA 4成分端フェード）
function buildWindCrescentSurfaceGeometry(chordDepth = 0.58, arcCurve = 0.30, arcSegs = 26, chordSegs = 6) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let ic = 0; ic <= chordSegs; ic++) {
    const v = ic / chordSegs; // 0 = 後端ウェイク（完全透明）, 1 = 前縁シャープ風刃
    // 後方への減衰を緩めて刃のボディ部分をしっかり残し、空や床を背にしても見落とさない視認性を確保
    const chordFade = v > 0.88
      ? (1.0 - (v - 0.88) / 0.12) * 0.55 + 0.45
      : Math.pow(v / 0.88, 0.92);

    for (let ia = 0; ia <= arcSegs; ia++) {
      const u = ia / arcSegs;      // 0 .. 1
      const s = u * 2 - 1;         // -1 .. +1
      const tipFade = Math.max(0, 1 - s * s);
      const wingEnv = Math.pow(tipFade, 0.56);

      const x = s * 0.5;
      const leadingZ = tipFade * arcCurve;
      const localChord = chordDepth * (0.32 + 0.68 * tipFade);
      const z = leadingZ - (1 - v) * localChord;
      const y = Math.sin(s * Math.PI) * (1 - v) * 0.036;

      const alpha = chordFade * wingEnv;
      positions.push(x, y, z);
      uvs.push(u * 2.4, v * 1.3);
      colors.push(1.0, 1.0, 1.0, alpha);
    }
  }

  const rowLen = arcSegs + 1;
  for (let ic = 0; ic < chordSegs; ic++) {
    for (let ia = 0; ia < arcSegs; ia++) {
      const a = ic * rowLen + ia;
      const b = a + 1;
      const c = a + rowLen;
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
 * 飛翔中の RMB「三日月風刃」先端に添える自分の色の発光縁ジオメトリ（進行方向は +Z・RGBA端フェード）
 */
function buildWindCrescentLeadingEdgeGeometry(edgeChord = 0.105, arcCurve = 0.315, arcSegs = 28, tiltPitch = 0) {
  const positions = [];
  const colors = [];
  const indices = [];
  const rows = [
    { frac: 1.0,  a: 0.0 },
    { frac: 0.46, a: 0.65 },
    { frac: 0.12, a: 1.0 },
    { frac: 0.0,  a: 0.24 },
  ];
  const cosP = Math.cos(tiltPitch);
  const sinP = Math.sin(tiltPitch);

  for (let ir = 0; ir < rows.length; ir++) {
    const rf = rows[ir].frac;
    const ra = rows[ir].a;
    for (let ia = 0; ia <= arcSegs; ia++) {
      const u = ia / arcSegs;
      const s = u * 2 - 1;
      const tipFade = Math.max(0, 1 - s * s);
      const wingFade = Math.pow(tipFade, 0.52);
      const x = s * 0.5;
      const leadingZ = tipFade * arcCurve;
      const localChord = edgeChord * (0.34 + 0.66 * tipFade);
      const dz = rf * localChord;
      const z = leadingZ - dz * cosP;
      const y = dz * sinP;
      const alpha = ra * wingFade;
      positions.push(x, y, z);
      colors.push(1.0, 1.0, 1.0, alpha);
    }
  }

  const rowLen = arcSegs + 1;
  for (let ir = 0; ir < rows.length - 1; ir++) {
    for (let ia = 0; ia < arcSegs; ia++) {
      const a = ir * rowLen + ia;
      const b = a + 1;
      const c = a + rowLen;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

/**
 * LMB「疾風弾」の先端を鋭く縁取る自分の色の極細V字カッターエッジ（+Zが進行方向・2枚交差・RGBA端フェード）
 */
function buildWindShotTipEdgeGeometry(span = 0.48, sweepBack = 0.48, edgeChord = 0.11, segs = 16) {
  const positions = [];
  const colors = [];
  const indices = [];
  const rows = [
    { frac: 1.0,  a: 0.0 },
    { frac: 0.45, a: 0.64 },
    { frac: 0.12, a: 1.0 },
    { frac: 0.0,  a: 0.22 },
  ];
  const rolls = [0, Math.PI * 0.5];

  for (let pIdx = 0; pIdx < rolls.length; pIdx++) {
    const cosR = Math.cos(rolls[pIdx]);
    const sinR = Math.sin(rolls[pIdx]);
    const baseVert = positions.length / 3;

    for (let ir = 0; ir < rows.length; ir++) {
      const rf = rows[ir].frac;
      const ra = rows[ir].a;
      for (let ia = 0; ia <= segs; ia++) {
        const u = ia / segs;
        const s = u * 2 - 1;
        const absS = Math.abs(s);
        const wingFade = Math.pow(Math.max(0, 1 - s * s), 0.52);
        const lat = s * span * 0.5;
        const leadZ = 0.65 - Math.pow(absS, 1.35) * sweepBack;
        const localChord = edgeChord * (0.38 + 0.62 * (1 - absS * 0.6));
        const z = leadZ - rf * localChord;
        const x = lat * cosR;
        const y = lat * sinR;
        const alpha = ra * wingFade;
        positions.push(x, y, z);
        colors.push(1.0, 1.0, 1.0, alpha);
      }
    }

    const rowLen = segs + 1;
    for (let ir = 0; ir < rows.length - 1; ir++) {
      for (let ia = 0; ia < segs; ia++) {
        const a = baseVert + ir * rowLen + ia;
        const b = a + 1;
        const c = a + rowLen;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

const WIND_SHOT_AIR_GEO = buildWindShotAirRibbonGeometry();
const WIND_SHOT_TIP_RIM_GEO = buildWindShotTipEdgeGeometry(0.50, 0.48, 0.125, 16);
const WIND_SHOT_TIP_CORE_GEO = buildWindShotTipEdgeGeometry(0.46, 0.46, 0.048, 16);

const WIND_CUTTER_MAIN_GEO = buildWindCrescentSurfaceGeometry(0.62, 0.30, 26, 6);
const WIND_CUTTER_EDGE_GEO = buildWindCrescentSurfaceGeometry(0.22, 0.31, 26, 4);
const WIND_CUTTER_WAKE_GEO = buildWindCrescentSurfaceGeometry(0.88, 0.28, 24, 5);
const WIND_CUTTER_RIM_GEO = buildWindCrescentLeadingEdgeGeometry(0.115, 0.318, 28, 0.0);
const WIND_CUTTER_RIM_TILT_GEO = buildWindCrescentLeadingEdgeGeometry(0.090, 0.318, 26, 0.32);
const WIND_CUTTER_RAZOR_GEO = buildWindCrescentLeadingEdgeGeometry(0.038, 0.322, 28, 0.0);


// 氷属性RMB（氷のクナイ）：多層透明結晶ジオメトリ（内部氷河コア＋外側透明クリスタル刃＋白銀エッジ＋忍者リング柄）
function buildIceKunaiGeometries() {
  // 中心の濃い氷河結晶コア（+Zが飛翔先端）
  const coreBoxes = [
    { x: 0, y: 0, z: 0.24, w: 0.085, h: 0.032, d: 0.42, color: 0x0ea5e9, ao: 1.0, rz: Math.PI * 0.25 },
    { x: 0, y: 0, z: 0.50, w: 0.048, h: 0.022, d: 0.22, color: 0x38bdf8, ao: 1.05, rz: Math.PI * 0.25 },
  ];
  // 外側を包む透き通った氷刃シェル（ひし形の鋭いクナイ刃）
  const shellBoxes = [
    { x: 0, y: 0, z: 0.22, w: 0.165, h: 0.054, d: 0.48, color: 0xe0f7ff, ao: 1.02 },
    { x: 0, y: 0, z: 0.52, w: 0.095, h: 0.036, d: 0.28, color: 0xf0f9ff, ao: 1.08 },
    { x: 0, y: 0, z: 0.69, w: 0.042, h: 0.020, d: 0.14, color: 0xffffff, ao: 1.1 },
    { x: 0, y: 0, z: -0.02, w: 0.115, h: 0.044, d: 0.14, color: 0xbae6fd, ao: 0.96 },
  ];
  // 刃の両縁を走る白銀エッジ発光
  const edgeBoxes = [
    { x: 0.082, y: 0, z: 0.26, w: 0.016, h: 0.014, d: 0.48, color: 0xffffff, ao: 1.0, ry: -0.16 },
    { x: -0.082, y: 0, z: 0.26, w: 0.016, h: 0.014, d: 0.48, color: 0xffffff, ao: 1.0, ry: 0.16 },
    { x: 0.0, y: 0, z: 0.68, w: 0.024, h: 0.024, d: 0.20, color: 0xffffff, ao: 1.0, rz: Math.PI * 0.25 },
  ];
  // 忍者クナイの黒布巻き柄＆末端リング
  const hiltBoxes = [
    { x: 0, y: 0, z: -0.22, w: 0.052, h: 0.052, d: 0.30, color: 0x1e293b, ao: 0.92 },
    { x: 0, y: 0, z: -0.09, w: 0.072, h: 0.072, d: 0.04, color: 0x334155, ao: 0.96 },
  ];
  return {
    coreGeo: mergeOrientedBoxesToGeometry(coreBoxes),
    shellGeo: mergeOrientedBoxesToGeometry(shellBoxes),
    edgeGeo: mergeOrientedBoxesToGeometry(edgeBoxes),
    hiltGeo: mergeOrientedBoxesToGeometry(hiltBoxes),
  };
}
const ICE_KUNAI_GEOS = buildIceKunaiGeometries();
const ICE_KUNAI_RING_GEO = new THREE.TorusGeometry(0.068, 0.014, 5, 12);
const ICE_KUNAI_TAIL_GEO = new THREE.CylinderGeometry(0.028, 0.004, 1.0, 6, 1, true);
ICE_KUNAI_TAIL_GEO.rotateX(Math.PI * 0.5);

export class ProjectileManager {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];
    // 森Q（三連強化）で同一対象へ複数本ヒットした際の2本目以降ダメージ半減トラッカー
    this._volleyHitTracker = new Map();
  }

  clear() {
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles.length = 0;
    this._volleyHitTracker.clear();
  }

  /**
   * 魔法1 (LMB): 炎＆多層オーラを纏った高速魔導弾（78m/s・4色対応・ソフトホーミング）
   */
  spawnMagicBolt(owner, origin, direction, target = null, opts = {}) {
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));
    const coreHex = cols.core;
    const midHex = cols.mid;
    const outerHex = cols.deep;

    const group = new THREE.Group();

    const coreMat = new THREE.MeshBasicMaterial({ color: coreHex });
    const core = new THREE.Mesh(FLAME_CORE_GEO, coreMat);
    core.position.z = 0.08;
    group.add(core);

    const glowMat = new THREE.MeshBasicMaterial({
      color: midHex,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const innerFlame = new THREE.Mesh(FLAME_INNER_CONE_GEO, glowMat);
    innerFlame.position.z = -0.22;
    group.add(innerFlame);

    const auraMat = new THREE.MeshBasicMaterial({
      color: outerHex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outerTail = new THREE.Mesh(FLAME_OUTER_TAIL_GEO, auraMat);
    outerTail.position.z = -0.42;
    group.add(outerTail);

    const auraShell = new THREE.Mesh(FLAME_AURA_SHELL_GEO, auraMat);
    auraShell.position.z = 0.04;
    group.add(auraShell);

    const wispSpinner = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const tongue = new THREE.Mesh(FLAME_TONGUE_GEO, glowMat);
      tongue.position.set(Math.cos(ang) * 0.22, Math.sin(ang) * 0.22, -0.18);
      tongue.rotation.z = ang;
      wispSpinner.add(tongue);
    }
    group.add(wispSpinner);

    group.position.copy(origin);
    group.lookAt(origin.clone().add(direction));
    this.scene.add(group);

    this.projectiles.push({
      kind: 'bolt',
      owner,
      target,
      isRemote: Boolean(opts.isRemote),
      seed: opts.seed || Math.floor(Math.random() * 999999) + 1,
      mesh: group,
      coreMat,
      glowMat,
      auraMat,
      wispSpinner,
      outerTail,
      auraShell,
      velocity: direction.clone().normalize().multiplyScalar(CONFIG.BOLT_SPEED),
      damage: CONFIG.BOLT_DAMAGE,
      wallDamage: CONFIG.BOLT_WALL_DAMAGE,
      life: 2.4,
      age: 0,
      trailTimer: 0,
      spinSeed: Math.random() * 6.28,
    });
  }

  /**
   * 魔法3 (E): 5連ホーミング魔法刃（4色対応）
   */
  /**
   * 岩属性 魔法1 (LMB): 重力で放物線を描く巨大ボクセル岩塊（弾速・連射は遅いがサイズ大＆高火力20ダメ）
   */
  spawnEarthBoulder(owner, origin, direction, opts = {}) {
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));
    const group = new THREE.Group();

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.06,
    });
    const bSeed = opts.seed || Math.floor(Math.random() * 999999) + 1;
    const variant = BOULDER_VARIANTS[Math.abs(bSeed) % BOULDER_VARIANTS.length];
    const stoneMesh = new THREE.Mesh(variant.stoneGeo, stoneMat);
    stoneMesh.castShadow = true;
    stoneMesh.receiveShadow = true;
    group.add(stoneMesh);

    // 提案A：岩の亀裂からプレイヤー色（青/赤/緑/黄）が不規則に発光
    const runeMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      transparent: true,
      opacity: 0.94,
    });
    const runeMesh = new THREE.Mesh(variant.runeGeo, runeMat);
    group.add(runeMesh);

    group.position.copy(origin);
    this.scene.add(group);

    // 放物線が届きやすいようほんの少しだけ上向き補正を加えて投擲
    const launchDir = direction.clone().normalize();
    const vel = launchDir.multiplyScalar(CONFIG.EARTH_BOULDER_SPEED);
    vel.y += 3.2;

    this.projectiles.push({
      kind: 'boulder',
      owner,
      target: null,
      isRemote: Boolean(opts.isRemote),
      seed: bSeed,
      mesh: group,
      coreMat: stoneMat,
      glowMat: runeMat,
      auraMat: null,
      velocity: vel,
      rotAxis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      damage: CONFIG.EARTH_BOULDER_DAMAGE,
      wallDamage: CONFIG.EARTH_BOULDER_WALL_DAMAGE,
      life: 4.2,
      age: 0,
      trailTimer: 0,
    });
  }

  /**
   * 森属性 矢プロジェクタイル（速射矢 / 強弓狙撃矢 / 毒矢）
   * - ホーミング完全OFF・細い当たり判定・軽い重力ドロップで当てる手応えのある弓挙動
   */
  spawnForestArrow(owner, origin, direction, opts = {}) {
    const mode = opts.mode || 'quick'; // 'quick' | 'snipe' | 'poison'
    const chargeRatio = typeof opts.chargeRatio === 'number' ? opts.chargeRatio : 1.0;
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));

    const isPoison = mode === 'poison';
    const isSnipe = mode === 'snipe';
    const tipColor = isPoison ? 0xd8b4fe : (isSnipe ? 0xffffff : cols.core);
    const coreStreakColor = isPoison ? 0x4ade80 : (isSnipe ? 0xffffff : cols.core);
    const glowColor = isPoison ? 0xa855f7 : (isSnipe ? cols.mid : cols.mid);
    const windColor = isPoison ? 0x22c55e : (isSnipe ? cols.core : 0x86efac);

    const group = new THREE.Group();

    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.05,
    });
    const shaftMesh = new THREE.Mesh(FOREST_ARROW_SHAFT_GEO, shaftMat);
    group.add(shaftMesh);

    const tipMat = new THREE.MeshBasicMaterial({ color: tipColor });
    const tipMesh = new THREE.Mesh(FOREST_ARROW_TIP_GEO, tipMat);
    group.add(tipMesh);

    // 先端の回転風圧スピアコーン（空気を切り裂くスピード感の要）
    const windMat = new THREE.MeshBasicMaterial({
      color: windColor,
      transparent: true,
      opacity: isSnipe ? 0.62 : (isPoison ? 0.55 : 0.42),
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const windCone = new THREE.Mesh(FOREST_ARROW_WIND_CONE_GEO, windMat);
    windCone.position.z = 0.28;
    const coneScale = isSnipe ? (1.15 + chargeRatio * 0.55) : (isPoison ? 1.1 : 0.85);
    windCone.scale.set(coneScale, coneScale, isSnipe ? 1.55 : 1.15);
    group.add(windCone);

    // 後方(-Z)へ飛距離に応じて鋭く伸びる2層高速ストリーク尾（芯白線＋外側風圧/属性尾）
    const coreStreakMat = new THREE.MeshBasicMaterial({
      color: coreStreakColor,
      transparent: true,
      opacity: isSnipe ? 0.96 : (isPoison ? 0.90 : 0.82),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreStreak = new THREE.Mesh(FOREST_ARROW_STREAK_CORE_GEO, coreStreakMat);
    group.add(coreStreak);

    const auraMat = new THREE.MeshBasicMaterial({
      color: glowColor,
      transparent: true,
      opacity: isSnipe ? 0.62 : (isPoison ? 0.58 : 0.42),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outerStreak = new THREE.Mesh(FOREST_ARROW_STREAK_OUTER_GEO, auraMat);
    group.add(outerStreak);

    // 初期ストリーク長
    const initStreak = 1.4;
    const widthMul = isSnipe ? (1.25 + chargeRatio * 0.55) : (isPoison ? 1.25 : 0.95);
    coreStreak.scale.set(widthMul, widthMul, initStreak);
    coreStreak.position.z = -initStreak * 0.5 + 0.35;
    outerStreak.scale.set(widthMul * 1.18, widthMul * 1.18, initStreak * 1.12);
    outerStreak.position.z = -initStreak * 0.56 + 0.2;

    if (isSnipe) {
      group.scale.setScalar(1.16);
    }

    const normDir = direction.clone().normalize();
    group.position.copy(origin);
    group.lookAt(origin.clone().add(normDir));
    this.scene.add(group);

    let speed = CONFIG.FOREST_ARROW_SPEED;
    let gravity = CONFIG.FOREST_ARROW_GRAVITY;
    let hitRadius = CONFIG.FOREST_ARROW_RADIUS;
    let damage = CONFIG.FOREST_ARROW_DAMAGE;
    let wallDamage = CONFIG.FOREST_ARROW_WALL_DAMAGE;
    let maxStreakLen = 8.5;

    if (isSnipe) {
      speed = THREE.MathUtils.lerp(CONFIG.FOREST_SNIPE_MIN_SPEED, CONFIG.FOREST_SNIPE_MAX_SPEED, chargeRatio);
      gravity = THREE.MathUtils.lerp(CONFIG.FOREST_SNIPE_GRAVITY, 1.1, chargeRatio);
      hitRadius = CONFIG.FOREST_SNIPE_RADIUS;
      damage = Math.round(THREE.MathUtils.lerp(CONFIG.FOREST_SNIPE_MIN_DAMAGE, CONFIG.FOREST_SNIPE_MAX_DAMAGE, chargeRatio));
      wallDamage = Math.round(CONFIG.FOREST_SNIPE_WALL_DAMAGE * chargeRatio);
      maxStreakLen = THREE.MathUtils.lerp(11.0, 18.5, chargeRatio);
    } else if (isPoison) {
      speed = CONFIG.FOREST_POISON_SPEED;
      gravity = CONFIG.FOREST_POISON_GRAVITY;
      hitRadius = CONFIG.FOREST_POISON_RADIUS;
      damage = CONFIG.FOREST_POISON_IMPACT_DAMAGE;
      wallDamage = CONFIG.FOREST_POISON_WALL_DAMAGE;
      maxStreakLen = 10.5;
    }

    const aSeed = opts.seed || Math.floor(Math.random() * 999999) + 1;
    this.projectiles.push({
      kind: 'arrow',
      arrowMode: mode,
      chargeRatio,
      volleyId: opts.volleyId || null,
      owner,
      target: null,
      isRemote: Boolean(opts.isRemote),
      seed: aSeed,
      mesh: group,
      coreMat: tipMat,
      glowMat: auraMat,
      auraMat,
      coreStreak,
      outerStreak,
      windCone,
      streakWidthMul: widthMul,
      maxStreakLen,
      traveled: 0,
      sonicDistAccum: 0,
      muzzleFxDone: false,
      gravity,
      hitRadius,
      velocity: normDir.multiplyScalar(speed),
      damage,
      wallDamage,
      life: 3.4,
      age: 0,
      trailTimer: 0,
    });
  }

  /**
   * 風属性 LMB: 超連射・低火力・低破壊力の疾風弾（蒼穹と同等のソフトホーミング付き・固形物ゼロ気流リボン）
   */
  spawnWindShot(owner, origin, direction, target = null, opts = {}) {
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));
    const streakTex = getWindStreakTexture();
    const wispTex = getWindWispTexture();
    const group = new THREE.Group();

    // 0. 裏打ちの彩度ベース気流コア（NormalBlending）：明るい空でも連射弾の軌道がくっきり追える
    const baseMat = new THREE.MeshBasicMaterial({
      color: cols.deep,
      map: streakTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const baseRibbon = new THREE.Mesh(WIND_SHOT_AIR_GEO, baseMat);
    baseRibbon.scale.set(1.06, 1.06, 1.24);
    baseRibbon.position.z = -0.10;
    group.add(baseRibbon);

    // 1. 中心を鋭く貫く白翠の極細風切り芯（透過ウィスプ）
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xf0fffb,
      map: wispTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreRibbon = new THREE.Mesh(WIND_SHOT_AIR_GEO, coreMat);
    coreRibbon.scale.set(0.72, 0.72, 1.12);
    group.add(coreRibbon);

    // 2. 外側をねじれながら流れる透過気流リボン（UVスクロール）
    const glowMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      map: streakTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outerRibbon = new THREE.Mesh(WIND_SHOT_AIR_GEO, glowMat);
    outerRibbon.scale.set(1.28, 1.28, 1.44);
    outerRibbon.position.z = -0.18;
    group.add(outerRibbon);

    // 3. 先端を鋭く縁取る自分の色のV字エッジ（NormalBlending 彩度縁＋Additive 発光縁＋高輝度コア）
    const tipBaseMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const tipBaseMesh = new THREE.Mesh(WIND_SHOT_TIP_RIM_GEO, tipBaseMat);
    const tipRimMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const tipRimMesh = new THREE.Mesh(WIND_SHOT_TIP_RIM_GEO, tipRimMat);
    tipRimMesh.position.z = 0.008;
    const tipCoreMat = new THREE.MeshBasicMaterial({
      color: cols.core,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const tipCoreMesh = new THREE.Mesh(WIND_SHOT_TIP_CORE_GEO, tipCoreMat);
    tipCoreMesh.position.z = 0.015;
    group.add(tipBaseMesh, tipRimMesh, tipCoreMesh);

    const normDir = direction.clone().normalize();
    group.position.copy(origin);
    group.lookAt(origin.clone().add(normDir));
    this.scene.add(group);

    this.projectiles.push({
      kind: 'wind_shot',
      owner,
      target,
      isRemote: Boolean(opts.isRemote),
      seed: opts.seed || Math.floor(Math.random() * 999999) + 1,
      mesh: group,
      coreMat,
      glowMat,
      auraMat: null,
      outerRibbon,
      velocity: normDir.multiplyScalar(CONFIG.WIND_SHOT_SPEED),
      damage: CONFIG.WIND_SHOT_DAMAGE,
      wallDamage: CONFIG.WIND_SHOT_WALL_DAMAGE,
      life: 1.85,
      age: 0,
      trailTimer: 0,
    });
  }

  /**
   * 風属性 RMB: 横方向に弧を描く極薄三日月風刃（固形物感ゼロ・3層気流曲面＋UV高速スクロール）
   */
  spawnWindCutter(owner, origin, direction, chargeRatio = 0.7, opts = {}) {
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));
    const streakTex = getWindStreakTexture();
    const ratio = THREE.MathUtils.clamp(chargeRatio, CONFIG.WIND_CUTTER_MIN_CHARGE, 1.0);
    const width = THREE.MathUtils.lerp(CONFIG.WIND_CUTTER_MIN_WIDTH, CONFIG.WIND_CUTTER_MAX_WIDTH, ratio);
    const speed = THREE.MathUtils.lerp(CONFIG.WIND_CUTTER_MIN_SPEED, CONFIG.WIND_CUTTER_MAX_SPEED, ratio);
    const damage = Math.round(THREE.MathUtils.lerp(CONFIG.WIND_CUTTER_MIN_DAMAGE, CONFIG.WIND_CUTTER_MAX_DAMAGE, ratio));
    const wallDamage = Math.round(THREE.MathUtils.lerp(CONFIG.WIND_CUTTER_MIN_WALL_DAMAGE, CONFIG.WIND_CUTTER_MAX_WALL_DAMAGE, ratio));

    const group = new THREE.Group();

    // 層-1：裏打ちの彩度ベース気流曲面（NormalBlending）：明るい空や白雲の前でも横幅いっぱいにくっきり視認！
    const baseMat = new THREE.MeshBasicMaterial({
      color: cols.deep,
      map: streakTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const baseMesh = new THREE.Mesh(WIND_CUTTER_MAIN_GEO, baseMat);
    baseMesh.scale.set(1.01, 1.0, 1.05);
    baseMesh.position.z = -0.015;
    group.add(baseMesh);

    // 層0：先端に沿って自分の色（青/赤/緑/黄）でくっきり光る発光縁（NormalBlending 彩度縁＋Additive 発光縁＋コア）
    const rimBaseMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const rimBaseMesh = new THREE.Mesh(WIND_CUTTER_RIM_GEO, rimBaseMat);
    rimBaseMesh.position.z = 0.046;

    const rimEdgeMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const rimMesh = new THREE.Mesh(WIND_CUTTER_RIM_GEO, rimEdgeMat);
    rimMesh.position.z = 0.052;
    const rimTiltMesh = new THREE.Mesh(WIND_CUTTER_RIM_TILT_GEO, rimEdgeMat);
    rimTiltMesh.position.z = 0.052;

    const razorMat = new THREE.MeshBasicMaterial({
      color: cols.core,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const razorMesh = new THREE.Mesh(WIND_CUTTER_RAZOR_GEO, razorMat);
    razorMesh.position.z = 0.058;
    group.add(rimBaseMesh, rimMesh, rimTiltMesh, razorMesh);

    // 層1：最前縁の直後を流れる高速気流エッジ（自分のコア色＋UVスクロール）
    const coreMat = new THREE.MeshBasicMaterial({
      color: cols.core,
      map: streakTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const edgeMesh = new THREE.Mesh(WIND_CUTTER_EDGE_GEO, coreMat);
    edgeMesh.position.z = 0.035;
    group.add(edgeMesh);

    // 層2：メインの弧状気流ブレード（プレイヤー色＋透明フェード）
    const glowMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      map: streakTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mainMesh = new THREE.Mesh(WIND_CUTTER_MAIN_GEO, glowMat);
    group.add(mainMesh);

    // 層3 & 4：上下に±14度傾けて重ねる極薄ウェイク気流（真横・真上から見ても立体的で板に見えない！）
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0x6ee7b7,
      map: streakTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wakeUpper = new THREE.Mesh(WIND_CUTTER_WAKE_GEO, auraMat);
    wakeUpper.rotation.x = 0.24;
    wakeUpper.position.set(0, 0.03, -0.06);
    const wakeLower = new THREE.Mesh(WIND_CUTTER_WAKE_GEO, auraMat);
    wakeLower.rotation.x = -0.24;
    wakeLower.position.set(0, -0.03, -0.06);
    group.add(wakeUpper, wakeLower);

    // 横幅はチャージ量で 3.2m〜6.4m へワイド展開
    const depthScale = 1.9 + ratio * 1.4;
    group.scale.set(width, 1.0 + ratio * 0.35, depthScale);

    const normDir = direction.clone().normalize();
    const worldUp = Math.abs(normDir.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const cutterRight = new THREE.Vector3().crossVectors(normDir, worldUp).normalize();

    group.position.copy(origin);
    group.lookAt(origin.clone().add(normDir));
    this.scene.add(group);

    this.projectiles.push({
      kind: 'wind_cutter',
      owner,
      target: null,
      isRemote: Boolean(opts.isRemote),
      seed: opts.seed || Math.floor(Math.random() * 999999) + 1,
      mesh: group,
      coreMat,
      glowMat,
      auraMat,
      wakeUpper,
      wakeLower,
      chargeRatio: ratio,
      cutterWidth: width,
      cutterRight,
      hitFighterIds: new Set(),
      velocity: normDir.multiplyScalar(speed),
      damage,
      wallDamage,
      life: 2.35,
      age: 0,
      trailTimer: 0,
    });
  }

  /**
   * 氷属性 RMB: 透き通る氷結晶のクナイ（チャージなし・長押し連射可・98m/s・7ダメ・ホーミングなし）
   */

  /**
   * 闇属性LMB：単発ピストル超高速小弾（155m/s・小口径・ほぼ直線・紫黒コア＋白紫トレイル）
   */
  spawnDarkPistolBullet(owner, origin, direction, opts = {}) {
    const dir = direction.clone().normalize();
    const group = new THREE.Group();
    group.position.copy(origin);
    group.lookAt(origin.clone().add(dir));

    const coreMat = new THREE.MeshBasicMaterial({ color: 0xf5d0fe });
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.56), coreMat);
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const aura = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.20, 0.78), auraMat);

    const tailMat = new THREE.MeshBasicMaterial({
      color: 0xd946ef,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tailMesh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.0), tailMat);
    tailMesh.position.z = -1.2;
    group.add(core, aura, tailMesh);
    this.scene.add(group);

    this.projectiles.push({
      kind: 'dark_pistol',
      owner,
      target: null,
      mesh: group,
      tailMesh,
      coreMat,
      glowMat: auraMat,
      startOrigin: origin.clone(),
      velocity: dir.multiplyScalar(CONFIG.DARK_PISTOL_SPEED),
      radius: CONFIG.DARK_PISTOL_RADIUS,
      damage: CONFIG.DARK_PISTOL_DAMAGE,
      wallDamage: CONFIG.DARK_PISTOL_WALL_DAMAGE,
      knockback: CONFIG.DARK_PISTOL_KNOCKBACK,
      life: 1.15,
      age: 0,
      traveled: 0,
      trailTimer: 0,
      isRemote: Boolean(opts.isRemote),
      seed: opts.seed || Math.floor(Math.random() * 999999) + 1,
    });
  }

  spawnIceKunai(owner, origin, direction, opts = {}) {
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));
    const crystalTex = getIceCrystalTexture();
    const group = new THREE.Group();

    const bodyGroup = new THREE.Group();

    // 1. 内部の濃い氷河結晶コア
    const coreMat = new THREE.MeshBasicMaterial({
      color: cols.deep,
      transparent: true,
      opacity: 0.85,
    });
    bodyGroup.add(new THREE.Mesh(ICE_KUNAI_GEOS.coreGeo, coreMat));

    // 2. 外側の高光沢・半透明クリスタル刃（氷特有の透明感と輝き）
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xdcf4ff,
      map: crystalTex,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.68,
    });
    bodyGroup.add(new THREE.Mesh(ICE_KUNAI_GEOS.shellGeo, shellMat));

    // 3. 白銀＆自機色の鋭利な刃先エッジ発光
    const glowMat = new THREE.MeshBasicMaterial({
      color: cols.core,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    bodyGroup.add(new THREE.Mesh(ICE_KUNAI_GEOS.edgeGeo, glowMat));

    // 4. 忍者クナイの黒柄＋自機色発光リング
    const hiltMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.15,
    });
    bodyGroup.add(new THREE.Mesh(ICE_KUNAI_GEOS.hiltGeo, hiltMat));

    const ringMat = new THREE.MeshBasicMaterial({ color: cols.mid });
    const ringMesh = new THREE.Mesh(ICE_KUNAI_RING_GEO, ringMat);
    ringMesh.position.z = -0.42;
    ringMesh.rotation.y = Math.PI * 0.5;
    bodyGroup.add(ringMesh);

    group.add(bodyGroup);

    // 後方へ細く尾を引く冷気ストリーク
    const tailMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tailMesh = new THREE.Mesh(ICE_KUNAI_TAIL_GEO, tailMat);
    tailMesh.scale.set(1.0, 1.0, 2.2);
    tailMesh.position.z = -1.2;
    group.add(tailMesh);

    const normDir = direction.clone().normalize();
    group.position.copy(origin);
    group.lookAt(origin.clone().add(normDir));
    this.scene.add(group);

    this.projectiles.push({
      kind: 'ice_kunai',
      owner,
      target: null,
      isRemote: Boolean(opts.isRemote),
      seed: opts.seed || Math.floor(Math.random() * 999999) + 1,
      mesh: group,
      bodyGroup,
      tailMesh,
      coreMat,
      glowMat,
      auraMat: tailMat,
      themeCols: cols,
      traveled: 0,
      velocity: normDir.multiplyScalar(CONFIG.ICE_KUNAI_SPEED),
      damage: CONFIG.ICE_KUNAI_DAMAGE,
      wallDamage: CONFIG.ICE_KUNAI_WALL_DAMAGE,
      life: 2.6,
      age: 0,
      trailTimer: 0,
    });
  }

  spawnHomingVolley(owner, target, origin, lookDir, rightVec, opts = {}) {
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));
    const coreHex = cols.core;
    const glowHex = cols.mid;
    const upVec = new THREE.Vector3(0, 1, 0);

    const spreadOffsets = [
      { rx: -0.9, ry: 0.55 },
      { rx: -0.45, ry: 0.9 },
      { rx: 0.0, ry: 1.05 },
      { rx: 0.45, ry: 0.9 },
      { rx: 0.9, ry: 0.55 },
    ];

    spreadOffsets.forEach((off, idx) => {
      const launchDir = lookDir
        .clone()
        .multiplyScalar(0.65)
        .addScaledVector(rightVec, off.rx)
        .addScaledVector(upVec, off.ry)
        .normalize();

      const group = new THREE.Group();
      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(0.15, 0.9, 4),
        new THREE.MeshBasicMaterial({ color: coreHex })
      );
      blade.rotation.x = Math.PI * 0.5;
      const aura = new THREE.Mesh(
        new THREE.ConeGeometry(0.25, 1.05, 4),
        new THREE.MeshBasicMaterial({ color: glowHex, transparent: true, opacity: 0.65 })
      );
      aura.rotation.x = Math.PI * 0.5;
      group.add(blade, aura);

      const spawnPos = origin
        .clone()
        .addScaledVector(rightVec, off.rx * 0.6)
        .addScaledVector(upVec, off.ry * 0.45);
      group.position.copy(spawnPos);
      group.lookAt(spawnPos.clone().add(launchDir));
      this.scene.add(group);

      this.projectiles.push({
        kind: 'homing',
        owner,
        target,
        isRemote: Boolean(opts.isRemote),
        seed: ((opts.seed || 100) + idx * 31) % 999999,
        mesh: group,
        coreMat: blade.material,
        glowMat: aura.material,
        auraMat: null,
        velocity: launchDir.multiplyScalar(CONFIG.HOMING_SPEED),
        damage: CONFIG.HOMING_DAMAGE,
        wallDamage: CONFIG.HOMING_WALL_DAMAGE,
        life: 4.5,
        age: 0,
        trailTimer: 0,
      });
    });
  }

  /**
   * 魔法2 (RMB): 140m/s で飛翔しながら後方へ極太レーザーの尾を引く貫通・穿孔チャージ砲
   * - 見てから4mエアダッシュやQガードで対処できる弾速を持ち、壁を最大5回貫通＆穿孔する
   * - 互いの飛翔レーザー先端同士が交差するとその場で BEAM CLASH!! が発生する
   */
  fireChargeBeam(owner, targets, origin, dir, chargeRatio, physics, stage, vfx, sound, callbacks, opts = {}) {
    const cols = getThemeColors(owner?.theme || (owner?.isLocalPlayer ? 'blue' : 'red'));
    const normDir = dir.clone().normalize();
    const beamRadius = 0.25 + chargeRatio * 0.28;
    const damage = Math.round(
      THREE.MathUtils.lerp(CONFIG.BEAM_MIN_DAMAGE, CONFIG.BEAM_MAX_DAMAGE, chargeRatio)
    );
    const carveRadius = THREE.MathUtils.lerp(
      CONFIG.BEAM_CARVE_MIN_RADIUS,
      CONFIG.BEAM_CARVE_MAX_RADIUS,
      chargeRatio
    );

    const group = new THREE.Group();

    const coreMat = new THREE.MeshBasicMaterial({
      color: cols.core,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: cols.mid,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const auraMat = new THREE.MeshBasicMaterial({
      color: cols.deep,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // 先端の白熱エネルギー球＆衝撃リング
    const headMesh = new THREE.Mesh(BEAM_HEAD_GEO, coreMat);
    headMesh.scale.set(beamRadius * 1.1, beamRadius * 1.1, beamRadius * 2.1);
    group.add(headMesh);

    const headAura = new THREE.Mesh(BEAM_HEAD_GEO, glowMat);
    headAura.scale.set(beamRadius * 1.9, beamRadius * 1.9, beamRadius * 3.1);
    group.add(headAura);

    const ringMesh = new THREE.Mesh(BEAM_RING_GEO, glowMat);
    ringMesh.scale.setScalar(beamRadius * 2.0);
    ringMesh.position.z = -0.35;
    group.add(ringMesh);

    // 後方(-Z)へ伸びる極太レーザー本体（移動距離に応じて長さを伸縮）
    const coreBeam = new THREE.Mesh(BEAM_UNIT_CORE_GEO, coreMat);
    const auraBeam = new THREE.Mesh(BEAM_UNIT_AURA_GEO, glowMat);
    const outerBeam = new THREE.Mesh(BEAM_UNIT_AURA_GEO, auraMat);
    group.add(coreBeam, auraBeam, outerBeam);

    const initLen = 1.6;
    coreBeam.scale.set(beamRadius * 0.52, beamRadius * 0.52, initLen);
    coreBeam.position.z = -initLen * 0.5;
    auraBeam.scale.set(beamRadius * 1.18, beamRadius * 1.18, initLen);
    auraBeam.position.z = -initLen * 0.5;
    outerBeam.scale.set(beamRadius * 1.75, beamRadius * 1.75, initLen * 0.92);
    outerBeam.position.z = -initLen * 0.46;

    group.position.copy(origin);
    group.lookAt(origin.clone().add(normDir));
    this.scene.add(group);

    // 発射口の魔法陣バースト＆発射SE
    if (vfx) {
      vfx.spawnMagicCircleBurst(origin, normDir, cols.mid, 0.95 + beamRadius * 1.5, 0.36);
    }
    if (sound) {
      sound.playLaserBeam(chargeRatio);
    }

    const maxTravel = CONFIG.BEAM_RANGE;
    this.projectiles.push({
      kind: 'beam',
      owner,
      target: null,
      isRemote: Boolean(opts.isRemote),
      seed: opts.seed || Math.floor(Math.random() * 999999) + 1,
      mesh: group,
      coreMat,
      glowMat,
      auraMat,
      coreBeam,
      auraBeam,
      outerBeam,
      headMesh,
      ringMesh,
      beamRadius,
      chargeRatio,
      carveRadius,
      origin: origin.clone(),
      dir: normDir.clone(),
      velocity: normDir.clone().multiplyScalar(CONFIG.BEAM_SPEED),
      traveled: 0,
      maxTravel,
      piercedCount: 0,
      hitBlockIds: new Set(),
      hitFighterIds: new Set(),
      damage,
      wallDamage: CONFIG.BEAM_WALL_DAMAGE * chargeRatio,
      life: maxTravel / CONFIG.BEAM_SPEED + 0.12,
      age: 0,
      trailTimer: 0,
    });
  }

  _removeProjectileAt(idx) {
    const p = this.projectiles[idx];
    if (!p) return;
    this.scene.remove(p.mesh);
    this.projectiles.splice(idx, 1);
  }

  update(dt, physics, stage, fighters, vfx, sound, callbacks, earthConstructs = null, beastConstructs = null) {
    // 1. 飛翔ビーム同士の空中衝突・相殺判定（BEAM CLASH!!）
    const clashedIndices = new Set();
    for (let i = 0; i < this.projectiles.length; i++) {
      const a = this.projectiles[i];
      if (a.kind !== 'beam' || clashedIndices.has(i)) continue;
      const aNext = a.mesh.position.clone().addScaledVector(a.velocity, dt);
      const aTailLen = Math.min(a.traveled, CONFIG.BEAM_TAIL_MAX_LEN * 0.55);
      const aSegStart = a.mesh.position.clone().addScaledVector(a.dir, -aTailLen);

      for (let j = i + 1; j < this.projectiles.length; j++) {
        const b = this.projectiles[j];
        if (b.kind !== 'beam' || clashedIndices.has(j)) continue;
        if (isSameTeam(a.owner, b.owner)) continue;

        const bNext = b.mesh.position.clone().addScaledVector(b.velocity, dt);
        const bTailLen = Math.min(b.traveled, CONFIG.BEAM_TAIL_MAX_LEN * 0.55);
        const bSegStart = b.mesh.position.clone().addScaledVector(b.dir, -bTailLen);

        const check = closestPointBetweenSegments(aSegStart, aNext, bSegStart, bNext);
        if (check.dist <= CONFIG.BEAM_CLASH_RADIUS) {
          clashedIndices.add(i);
          clashedIndices.add(j);

          const clashPt = check.midpoint;
          const clashSeed = (a.seed ^ b.seed) >>> 0;
          vfx.spawnBeamClash(clashPt, a.dir);
          sound.playBeamClash();
          if (stage) {
            const shouldBroadcast = Boolean(callbacks && callbacks.isOnlineMatch && (a.owner?.isLocalPlayer || b.owner?.isLocalPlayer));
            stage.damageBlocksInRadius(clashPt, 6.2, 150, vfx, sound, physics, a.owner, {
              isBeam: true,
              carveRadius: 3.4,
              seed: clashSeed,
              isRemote: !shouldBroadcast && Boolean(callbacks && callbacks.isOnlineMatch),
              callbacks,
            });
          }
          if (callbacks && callbacks.onBeamClash) {
            callbacks.onBeamClash(clashPt, clashSeed);
          }
          break;
        }
      }
    }

    if (clashedIndices.size > 0) {
      const sorted = Array.from(clashedIndices).sort((x, y) => y - x);
      for (const idx of sorted) {
        this._removeProjectileAt(idx);
      }
    }

    // 2. 全プロジェクタイル（通常弾・追尾弾・飛翔チャージレーザー）の移動＆線分CCD更新
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.age += dt;

      if (p.kind === 'beam') {
        this._updateFlyingBeam(p, i, dt, physics, stage, fighters, vfx, sound, callbacks, earthConstructs);
        continue;
      }

      // 追尾処理：E弾幕は強追尾、通常攻撃(bolt)は前方コーン内のみ緩やかなソフトホーミング
      if (p.kind === 'homing' && p.age > 0.16 && p.target && p.target.hp > 0 && !isSameTeam(p.owner, p.target)) {
        const desiredDir = new THREE.Vector3()
          .subVectors(p.target.getCenterPosition(), p.mesh.position)
          .normalize();
        const curSpeed = p.velocity.length();
        const curDir = p.velocity.clone().divideScalar(Math.max(0.001, curSpeed));
        curDir.lerp(desiredDir, Math.min(1, CONFIG.HOMING_TURN_RATE * dt)).normalize();
        p.velocity.copy(curDir.multiplyScalar(curSpeed));
        p.mesh.lookAt(p.mesh.position.clone().add(curDir));
      } else if ((p.kind === 'bolt' || p.kind === 'wind_shot') && p.age > 0.04 && p.target && p.target.hp > 0 && !isSameTeam(p.owner, p.target)) {
        const toTarget = new THREE.Vector3().subVectors(p.target.getCenterPosition(), p.mesh.position);
        const targetDist = toTarget.length();
        if (targetDist > 0.8 && targetDist <= CONFIG.BOLT_HOMING_MAX_DIST) {
          const desiredDir = toTarget.divideScalar(targetDist);
          const curSpeed = p.velocity.length();
          const curDir = p.velocity.clone().divideScalar(Math.max(0.001, curSpeed));
          if (curDir.dot(desiredDir) >= CONFIG.BOLT_HOMING_CONE_COS) {
            const turnMult = p.owner && p.owner.isLocalPlayer ? 1.0 : 0.45;
            curDir.lerp(desiredDir, Math.min(1, CONFIG.BOLT_HOMING_TURN_RATE * turnMult * dt)).normalize();
            p.velocity.copy(curDir.multiplyScalar(curSpeed));
            p.mesh.lookAt(p.mesh.position.clone().add(curDir));
          }
        }
      }

      // 岩属性LMB：重力による放物線落下＆3D回転（ホーミングなし）
      if (p.kind === 'boulder') {
        p.velocity.y -= CONFIG.EARTH_BOULDER_GRAVITY * dt;
        p.mesh.rotation.x += dt * 5.2;
        p.mesh.rotation.z += dt * 4.1;
      } else if (p.kind === 'arrow') {
        // 発射1フレーム目のマズル風圧リング（ローカル・AI・オンラインリモート共通で自動再生）
        if (!p.muzzleFxDone && vfx) {
          p.muzzleFxDone = true;
          const initDir = p.velocity.clone().normalize();
          if (p.arrowMode === 'snipe') {
            vfx.spawnShockRing(p.mesh.position, initDir, p.glowMat.color.getHex(), 0.18, 1.85 + p.chargeRatio * 0.9, 0.22);
            vfx.spawnShockRing(p.mesh.position.clone().addScaledVector(initDir, 0.55), initDir, 0xffffff, 0.12, 1.25 + p.chargeRatio * 0.5, 0.16);
          } else if (p.arrowMode === 'poison') {
            vfx.spawnShockRing(p.mesh.position, initDir, 0xa855f7, 0.16, 1.35, 0.18);
          } else {
            vfx.spawnShockRing(p.mesh.position, initDir, p.glowMat.color.getHex(), 0.12, 0.95, 0.14);
          }
        }

        // 森属性の矢：ホーミング完全OFF・軽い重力ドロップ＋軌道に沿って先端が自然に傾く
        p.velocity.y -= (p.gravity || CONFIG.FOREST_ARROW_GRAVITY) * dt;
        const arrowStep = p.velocity.length() * dt;
        p.traveled = (p.traveled || 0) + arrowStep;

        if (p.velocity.lengthSq() > 0.1) {
          p.mesh.lookAt(p.mesh.position.clone().add(p.velocity));
        }
        // 高速風切りストリーク尾を飛翔距離に応じて鋭く伸長＆風圧コーンを高速スピン
        if (p.coreStreak && p.outerStreak) {
          const sLen = Math.max(1.4, Math.min(p.traveled + 1.2, p.maxStreakLen || 9.0));
          const wm = p.streakWidthMul || 1.0;
          const pulse = 0.9 + Math.sin(p.age * 62.0) * 0.14;
          p.coreStreak.scale.set(wm * pulse, wm * pulse, sLen);
          p.coreStreak.position.z = -sLen * 0.5 + 0.35;
          p.outerStreak.scale.set(wm * 1.22 * pulse, wm * 1.22 * pulse, sLen * 1.12);
          p.outerStreak.position.z = -sLen * 0.56 + 0.2;
        }
        if (p.windCone) {
          p.windCone.rotation.z += dt * (p.arrowMode === 'snipe' ? 28.0 : 18.0);
        }
        // 強弓狙撃(RMB)：14m飛ぶごとに空間へ薄いソニック風圧リングを残して超弾速を視覚化！
        if (p.arrowMode === 'snipe' && vfx) {
          p.sonicDistAccum = (p.sonicDistAccum || 0) + arrowStep;
          if (p.sonicDistAccum >= 14.0) {
            p.sonicDistAccum = 0;
            const sDir = p.velocity.clone().normalize();
            vfx.spawnShockRing(p.mesh.position, sDir, p.glowMat.color.getHex(), 0.15, 1.35 + p.chargeRatio * 0.55, 0.20);
          }
        }
      }

      // 闇属性LMBピストル：超高速直進小弾＋細長い紫トレイル
      if (p.kind === 'dark_pistol') {
        const dStep = p.velocity.length() * dt;
        p.traveled = (p.traveled || 0) + dStep;
        if (p.tailMesh) {
          const tLen = Math.max(1.4, Math.min(p.traveled + 0.6, 6.4));
          p.tailMesh.scale.set(1.0, 1.0, tLen);
          p.tailMesh.position.z = -tLen * 0.5;
        }
      }

      // 氷属性RMBクナイ：軽い重力ドロップ＋軌道追従＋鋭い軸回転
      if (p.kind === 'ice_kunai') {
        p.velocity.y -= CONFIG.ICE_KUNAI_GRAVITY * dt;
        const kStep = p.velocity.length() * dt;
        p.traveled = (p.traveled || 0) + kStep;
        if (p.velocity.lengthSq() > 0.1) {
          p.mesh.lookAt(p.mesh.position.clone().add(p.velocity));
        }
        if (p.bodyGroup) p.bodyGroup.rotation.z += dt * 22.0;
        if (p.tailMesh) {
          const tLen = Math.max(1.2, Math.min(p.traveled + 0.8, 5.8));
          p.tailMesh.scale.set(1.0, 1.0, tLen);
          p.tailMesh.position.z = -tLen * 0.5 - 0.15;
        }
      }

      // 風属性の気流ゆらぎ（固形物に見えない自然な回転・脈動）
      if (p.kind === 'wind_shot' && p.outerRibbon) {
        p.outerRibbon.rotation.z += dt * 15.0;
      } else if (p.kind === 'wind_cutter' && p.wakeUpper && p.wakeLower) {
        const wFlutter = Math.sin(p.age * 38.0) * 0.06;
        p.wakeUpper.rotation.x = 0.24 + wFlutter;
        p.wakeLower.rotation.x = -0.24 - wFlutter;
      }

      // 通常攻撃の炎＆オーラゆらめき
      if (p.kind === 'bolt' && p.wispSpinner) {
        p.wispSpinner.rotation.z += dt * 16.0;
        const flicker = 0.9 + Math.sin(p.age * 36.0 + p.spinSeed) * 0.18;
        p.outerTail.scale.set(flicker, flicker, 0.88 + Math.cos(p.age * 28.0 + p.spinSeed) * 0.24);
        p.auraShell.rotation.x += dt * 7.0;
        p.auraShell.rotation.y += dt * 9.0;
        p.auraShell.scale.setScalar(0.92 + Math.sin(p.age * 30.0 + p.spinSeed) * 0.14);
      }

      const stepDist = p.velocity.length() * dt;
      const dir = p.velocity.clone().normalize();
      const prevPos = p.mesh.position.clone();
      const nextPos = prevPos.clone().addScaledVector(p.velocity, dt);

      const wallHit = physics.raycast(prevPos, dir, stepDist + 0.42);
      const segEnd = wallHit ? wallHit.point : nextPos;

      // 対人線分CCD（全アクティブ敵ファイター・2v2味方誤射なし・反射なし）
      let consumed = false;
      for (const target of fighters) {
        if (!target || target.hp <= 0 || isSameTeam(p.owner, target)) continue;
        if (p.hitFighterIds && p.hitFighterIds.has(target.id)) continue;

        const center = target.getCenterPosition();
        let hitDetected = false;
        let hitPos = null;

        if (p.kind === 'wind_cutter') {
          // 横方向に弧を描くワイド判定：進行方向に直交する cutterRight 上で横幅いっぱい（±width/2）を判定
          const segHit = distancePointToSegment(center, prevPos, segEnd);
          const rel = new THREE.Vector3().subVectors(center, segHit.closest);
          const halfW = (p.cutterWidth || 4.0) * 0.5;
          const latProj = THREE.MathUtils.clamp(rel.dot(p.cutterRight), -halfW, halfW);
          const arcNorm = latProj / Math.max(0.1, halfW);
          // 弧のカーブ分だけ前方(+dir)オフセットを加味した最接近点
          const arcPt = segHit.closest.clone()
            .addScaledVector(p.cutterRight, latProj)
            .addScaledVector(dir, (1 - arcNorm * arcNorm) * 0.45);
          if (arcPt.distanceTo(center) <= 1.08 + (target.isBeastMode ? CONFIG.BEAST_ULT_HITBOX_BONUS : 0)) {
            hitDetected = true;
            hitPos = arcPt;
          }
        } else {
          const hitRadius =
            p.kind === 'arrow'
              ? (p.hitRadius || CONFIG.FOREST_ARROW_RADIUS)
              : p.kind === 'ice_kunai'
                ? CONFIG.ICE_KUNAI_RADIUS
              : p.kind === 'wind_shot'
                ? CONFIG.WIND_SHOT_RADIUS
                : (p.kind === 'boulder' ? CONFIG.EARTH_BOULDER_RADIUS : (p.kind === 'bolt' ? CONFIG.BOLT_HIT_RADIUS : 1.25));
          const segHit = distancePointToSegment(center, prevPos, segEnd);
          if (segHit.dist <= hitRadius) {
            hitDetected = true;
            hitPos = segHit.closest;
          }
        }

        if (hitDetected) {
          let finalDamage = p.damage;
          // 森Q（三連強化）：同一射撃の2本目以降が同じ敵に当たった場合はダメージ半減
          if (p.kind === 'arrow' && p.volleyId) {
            let hitSet = this._volleyHitTracker.get(p.volleyId);
            if (!hitSet) {
              hitSet = new Set();
              this._volleyHitTracker.set(p.volleyId, hitSet);
              if (this._volleyHitTracker.size > 64) {
                const oldestKey = this._volleyHitTracker.keys().next().value;
                this._volleyHitTracker.delete(oldestKey);
              }
            }
            if (hitSet.has(target.id)) {
              finalDamage = Math.max(1, Math.round(p.damage * CONFIG.FOREST_BUFF_EXTRA_HIT_MULT));
            } else {
              hitSet.add(target.id);
            }
          }

          const isSnipeArrow = p.kind === 'arrow' && p.arrowMode === 'snipe';
          const isPoisonArrow = p.kind === 'arrow' && p.arrowMode === 'poison';
          const isWindShot = p.kind === 'wind_shot';
          const isWindCutter = p.kind === 'wind_cutter';
          const pushMag =
            p.kind === 'boulder'
              ? CONFIG.EARTH_BOULDER_KNOCKBACK
              : p.kind === 'dark_pistol'
                ? CONFIG.DARK_PISTOL_KNOCKBACK
              : p.kind === 'ice_kunai'
                ? CONFIG.ICE_KUNAI_KNOCKBACK
              : isWindShot
                ? CONFIG.WIND_SHOT_KNOCKBACK
                : isWindCutter
                  ? (6.5 + (p.chargeRatio || 0.7) * 5.0)
                  : isSnipeArrow
                    ? (7.0 + (p.chargeRatio || 0.7) * 7.5)
                    : (p.kind === 'homing' ? 7.5 : 4.2);
          const push = dir.clone().setY(0).normalize().multiplyScalar(pushMag);

          if (p.kind === 'boulder') {
            push.y = 5.5;
            vfx.spawnShockRing(hitPos, dir.clone().negate(), p.glowMat.color.getHex(), 0.35, 2.8, 0.24);
            vfx.spawnPersistentDebris(hitPos, new THREE.Vector3(1.2, 1.2, 1.2), 0x5c554e, dir.clone().negate(), 6);
          } else if (p.kind === 'bolt') {
            vfx.spawnFlameImpact(
              hitPos,
              dir.clone().negate(),
              p.coreMat.color.getHex(),
              p.glowMat.color.getHex()
            );
          } else if (isPoisonArrow) {
            vfx.spawnPoisonImpact(hitPos, dir.clone().negate());
          } else if (isSnipeArrow) {
            vfx.spawnShockRing(hitPos, dir.clone().negate(), p.glowMat.color.getHex(), 0.28, 2.7, 0.24);
          } else if (isWindCutter) {
            if (vfx.spawnWindSwirl) vfx.spawnWindSwirl(hitPos, dir.clone().negate(), p.glowMat.color.getHex(), 8, 1.3);
            vfx.spawnShockRing(hitPos, dir.clone().negate(), 0x6ee7b7, 0.25, 2.4, 0.20);
          } else if (isWindShot) {
            if (vfx.spawnWindSwirl) vfx.spawnWindSwirl(hitPos, dir.clone().negate(), p.glowMat.color.getHex(), 3, 0.65);
          } else if (p.kind === 'dark_pistol') {
            if (vfx.spawnDarkPistolImpact) vfx.spawnDarkPistolImpact(hitPos, dir.clone().negate());
          } else if (p.kind === 'ice_kunai') {
            if (vfx.spawnIceShatter) vfx.spawnIceShatter(hitPos, dir.clone().negate(), p.themeCols, false);
            if (sound && sound.playIceShatter) sound.playIceShatter(false);
          }

          const isHeavyHit = p.kind === 'boulder' || isSnipeArrow || (isWindCutter && (p.chargeRatio || 0) >= 0.6);
          target.receiveMagicDamage(p.owner, finalDamage, push, hitPos.clone(), vfx, sound, callbacks, isHeavyHit, {
            applyPoison: isPoisonArrow,
          });
          if (isWindCutter && p.hitFighterIds) {
            // 三日月風刃は同一対象に1回のみヒットし、そのまま駆け抜ける（2v2/FFAで複数巻き込み可能）
            p.hitFighterIds.add(target.id);
          } else {
            consumed = true;
            break;
          }
        }
      }

      // 野獣召喚獣（オオカミ／クマ）への全弾ヒット受付
      if (!consumed && beastConstructs && !p.isRemote) {
        const sHit = beastConstructs.checkSegmentHitSummons(
          prevPos,
          segEnd,
          (p.hitRadius || 0.45),
          p.owner,
          p.damage || 12,
          dir,
          vfx,
          sound,
          callbacks
        );
        if (sHit && p.kind !== 'wind_cutter') {
          consumed = true;
        }
      }

      if (consumed) {
        if (p.kind === 'dark_pistol' && vfx && vfx.spawnDarkPistolTracer && p.startOrigin) {
          vfx.spawnDarkPistolTracer(p.startOrigin, segEnd);
        }
        if (p.kind === 'arrow' && vfx) {
          const streakBack = Math.min(p.traveled || 4.0, p.arrowMode === 'snipe' ? 16.0 : 8.0);
          const streakStart = segEnd.clone().addScaledVector(dir, -streakBack);
          const rRad = p.arrowMode === 'snipe' ? (0.075 + (p.chargeRatio || 0.7) * 0.055) : 0.05;
          const rCore = p.arrowMode === 'poison' ? 0x4ade80 : 0xffffff;
          vfx.spawnLaserBeam(streakStart, segEnd, rCore, p.glowMat.color.getHex(), rRad, p.arrowMode === 'snipe' ? 0.18 : 0.12);
        }
        this._removeProjectileAt(i);
        continue;
      }

      if (wallHit) {
        const block = wallHit.collider.blockRef;
        let carvedHole = false;
        const isSnipeArrow = p.kind === 'arrow' && p.arrowMode === 'snipe';
        const isWindCutter = p.kind === 'wind_cutter';
        const isWindShot = p.kind === 'wind_shot';
        const isDarkPistol = p.kind === 'dark_pistol';
        if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
          // チャージ攻撃（強弓狙撃矢／三日月風刃）は岩壁を1発粉砕、通常攻撃は1発分
          carvedHole = earthConstructs.damageEarthWall(block, isSnipeArrow || isWindCutter, wallHit.point, dir, physics, vfx, sound, {
            isRemote: p.isRemote,
            callbacks,
          });
        } else if (block && !block.destroyed && stage) {
          // 風属性は建物破壊性能を低く抑える（大穴穿孔なし・小半径）
          carvedHole = stage.damageBlock(block, p.wallDamage, wallHit.point, dir, vfx, sound, physics, p.owner, {
            isBeam: isSnipeArrow,
            radius: isSnipeArrow
              ? (1.1 + (p.chargeRatio || 0.7) * 0.4)
              : isDarkPistol
                ? 0.30
              : isWindShot
                ? 0.55
                : isWindCutter
                  ? 1.05
                  : (p.kind === 'boulder' ? 1.6 : (p.kind === 'homing' ? 1.4 : 0.85)),
            seed: p.seed,
            isRemote: p.isRemote,
            callbacks,
          });
        }
        if (p.kind === 'bolt') {
          vfx.spawnFlameImpact(
            wallHit.point,
            wallHit.normal,
            p.coreMat.color.getHex(),
            p.glowMat.color.getHex()
          );
        } else if (p.kind === 'boulder') {
          vfx.spawnShockRing(wallHit.point, wallHit.normal, p.glowMat.color.getHex(), 0.3, 2.5, 0.24);
          vfx.spawnPersistentDebris(wallHit.point, new THREE.Vector3(1.2, 1.2, 1.2), 0x5c554e, wallHit.normal, 7);
          vfx.spawnSparks(wallHit.point, p.glowMat.color.getHex(), 10, 9, 0.12);
          if (sound) sound.playLand(0.85);
        } else if (p.kind === 'arrow') {
          // 着弾した瞬間の空気切り裂き残光線
          const streakBack = Math.min(p.traveled || 4.0, p.arrowMode === 'snipe' ? 16.0 : 7.5);
          const streakStart = wallHit.point.clone().addScaledVector(dir, -streakBack);
          const rRad = p.arrowMode === 'snipe' ? (0.07 + (p.chargeRatio || 0.7) * 0.05) : 0.045;
          const rCore = p.arrowMode === 'poison' ? 0x4ade80 : 0xffffff;
          vfx.spawnLaserBeam(streakStart, wallHit.point, rCore, p.glowMat.color.getHex(), rRad, p.arrowMode === 'snipe' ? 0.17 : 0.11);

          if (p.arrowMode === 'poison') {
            vfx.spawnPoisonImpact(wallHit.point, wallHit.normal);
          } else {
            vfx.spawnSparks(wallHit.point, p.glowMat.color.getHex(), p.arrowMode === 'snipe' ? 16 : 8, 9, 0.11);
            if (p.arrowMode === 'snipe') {
              vfx.spawnShockRing(wallHit.point, wallHit.normal, p.glowMat.color.getHex(), 0.25, 2.4, 0.22);
            }
          }
        } else if (p.kind === 'wind_cutter') {
          if (vfx.spawnWindSwirl) vfx.spawnWindSwirl(wallHit.point, wallHit.normal, p.glowMat.color.getHex(), 9, 1.35);
          vfx.spawnShockRing(wallHit.point, wallHit.normal, 0x6ee7b7, 0.28, 2.5, 0.20);
        } else if (p.kind === 'ice_kunai') {
          p.trailTimer = 0.032;
          if (vfx.spawnIceSnowflake) {
            vfx.spawnIceSnowflake(p.mesh.position, dir.clone().negate().multiplyScalar(2.5), Math.random() < 0.5 ? 0xffffff : 0xbae6fd, 0.16, 0.24);
          }
        } else if (p.kind === 'dark_pistol') {
          if (vfx.spawnDarkPistolImpact) vfx.spawnDarkPistolImpact(wallHit.point, wallHit.normal);
          if (vfx.spawnDarkPistolTracer && p.startOrigin) {
            vfx.spawnDarkPistolTracer(p.startOrigin, wallHit.point);
          }
        } else if (p.kind === 'wind_shot') {
          if (vfx.spawnWindSwirl) vfx.spawnWindSwirl(wallHit.point, wallHit.normal, p.glowMat.color.getHex(), 3, 0.6);
        } else if (p.kind === 'ice_kunai') {
          if (vfx.spawnIceShatter) vfx.spawnIceShatter(wallHit.point, wallHit.normal, p.themeCols, false);
          if (sound && sound.playIceShatter) sound.playIceShatter(false);
        } else {
          vfx.spawnSparks(wallHit.point, p.glowMat.color.getHex(), 8, 7, 0.1);
          if (p.kind === 'homing' && (!block || (!carvedHole && !block.destroyed))) {
            vfx.spawnSurfaceCrater(wallHit.point, wallHit.normal, 0.95);
          }
        }
        this._removeProjectileAt(i);
        continue;
      }

      p.mesh.position.copy(nextPos);

      p.trailTimer -= dt;
      if (p.trailTimer <= 0) {
        if (p.kind === 'bolt') {
          p.trailTimer = 0.02;
          vfx.spawnFlameTrail(
            p.mesh.position,
            dir,
            p.glowMat.color.getHex(),
            p.auraMat ? p.auraMat.color.getHex() : p.glowMat.color.getHex()
          );
        } else if (p.kind === 'boulder') {
          p.trailTimer = 0.04;
          vfx.spawnSparks(p.mesh.position, p.glowMat.color.getHex(), 2, 2.6, 0.09, 3.0);
        } else if (p.kind === 'arrow') {
          if (p.arrowMode === 'poison') {
            p.trailTimer = 0.018;
            vfx.spawnSparks(p.mesh.position, 0xa855f7, 2, 2.8, 0.10, -1.2);
            vfx.spawnSparks(p.mesh.position, 0x4ade80, 2, 2.4, 0.09, -0.8);
          } else if (p.arrowMode === 'snipe') {
            p.trailTimer = 0.012;
            vfx.spawnSparks(p.mesh.position, 0xffffff, 2, 3.2, 0.085, 0.2);
            vfx.spawnSparks(p.mesh.position, p.glowMat.color.getHex(), 2, 2.8, 0.08, 0.2);
          } else {
            p.trailTimer = 0.02;
            vfx.spawnSparks(p.mesh.position, p.glowMat.color.getHex(), 2, 2.2, 0.075, 0.4);
          }
        } else if (p.kind === 'wind_cutter') {
          p.trailTimer = 0.018;
          const halfW = (p.cutterWidth || 4.0) * 0.44;
          const backFlow = dir.clone().negate();
          if (vfx.spawnWindWisp) {
            // 両翼端＆中央からちぎれ飛ぶ高視認性の渦気流ウィスプ（Normal+Additive混在）
            vfx.spawnWindWisp(p.mesh.position.clone().addScaledVector(p.cutterRight, halfW), backFlow.clone().addScaledVector(p.cutterRight, 0.22), p.glowMat.color.getHex(), { length: 1.75, width: 0.22, speed: 6.0, life: 0.20, opacity: 0.80, normalBlend: true });
            vfx.spawnWindWisp(p.mesh.position.clone().addScaledVector(p.cutterRight, -halfW), backFlow.clone().addScaledVector(p.cutterRight, -0.22), p.glowMat.color.getHex(), { length: 1.75, width: 0.22, speed: 6.0, life: 0.20, opacity: 0.80, normalBlend: true });
            vfx.spawnWindWisp(p.mesh.position, backFlow, 0xd1fae5, { length: 2.0, width: 0.19, speed: 5.0, life: 0.17, jitter: 0.45, opacity: 0.72 });
          }
        } else if (p.kind === 'wind_shot') {
          p.trailTimer = 0.022;
          if (vfx.spawnWindWisp) {
            const useN = Math.random() < 0.45;
            vfx.spawnWindWisp(p.mesh.position, dir.clone().negate(), useN ? p.glowMat.color.getHex() : 0xd1fae5, {
              length: 1.25,
              width: 0.15,
              speed: 4.5,
              life: 0.15,
              jitter: 0.14,
              opacity: useN ? 0.74 : 0.76,
              normalBlend: useN,
            });
          }
        } else {
          p.trailTimer = 0.025;
          vfx.spawnSparks(p.mesh.position, p.glowMat.color.getHex(), 1, 1.8, 0.07, 1.5);
        }
      }

      if (p.life <= 0) {
        this._removeProjectileAt(i);
      }
    }
  }

  _updateFlyingBeam(p, idx, dt, physics, stage, fighters, vfx, sound, callbacks, earthConstructs = null) {
    const stepDist = CONFIG.BEAM_SPEED * dt;
    const prevPos = p.mesh.position.clone();
    const nextPos = prevPos.clone().addScaledVector(p.dir, stepDist);

    // 1. 地形貫通＆穿孔チェック（当たった部分だけ丸く穴を開けながら最大5構造物まで貫通）
    const hits = physics.raycastAll(prevPos, p.dir, stepDist + 0.45);
    let stopped = false;
    let hitFighter = false;
    let hitSolidTerrain = false;
    let stopPoint = nextPos;
    let stopNormal = p.dir.clone().negate();

    for (let hIdx = 0; hIdx < hits.length; hIdx++) {
      const h = hits[hIdx];
      const block = h.collider.blockRef;
      if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
        // 岩Qの岩壁はチャージ攻撃1発で即粉砕（同時にこのビームを受け止めて防御機能を果たす）
        earthConstructs.damageEarthWall(block, true, h.point, p.dir, physics, vfx, sound, {
          isRemote: p.isRemote,
          callbacks,
        });
        vfx.spawnShockRing(h.point, h.normal, p.glowMat.color.getHex(), 0.4, 3.6, 0.28);
        vfx.spawnSparks(h.point, p.glowMat.color.getHex(), 18, 13, 0.15);
        stopped = true;
        hitSolidTerrain = false;
        stopPoint = h.point.clone();
        stopNormal = h.normal.clone();
        break;
      } else if (block && !block.destroyed && stage) {
        const bKey = block.blockId || block.chunkId || h.collider.id;
        if (p.hitBlockIds.has(bKey)) continue;
        p.hitBlockIds.add(bKey);

        const canPierce = p.chargeRatio >= 0.4 && p.piercedCount < CONFIG.BEAM_MAX_PIERCE_BLOCKS;
        const carved = stage.damageBlock(block, p.wallDamage, h.point, p.dir, vfx, sound, physics, p.owner, {
          isBeam: true,
          radius: p.carveRadius,
          seed: ((p.seed + p.piercedCount * 97) >>> 0),
          isRemote: p.isRemote,
          callbacks,
        });
        p.piercedCount += 1;

        vfx.spawnShockRing(h.point, h.normal, p.glowMat.color.getHex(), 0.35, 3.2, 0.26);
        vfx.spawnSparks(h.point, p.glowMat.color.getHex(), 14, 12, 0.14);

        if (block.isFloorTile) {
          stage.damageBlocksInRadius(h.point, 2.0 + p.chargeRatio * 1.4, 95 * p.chargeRatio, vfx, null, physics, p.owner, {
            isBeam: true,
            carveRadius: p.carveRadius * 0.85,
            seed: ((p.seed + 701) >>> 0),
            isRemote: p.isRemote,
            callbacks,
          });
          stopped = true;
          hitSolidTerrain = !carved && !block.destroyed;
          stopPoint = h.point.clone();
          stopNormal = h.normal.clone();
          break;
        }
        if (!canPierce || !carved) {
          stopped = true;
          // 穴が空いた空洞にはクレーターを出さず、実体表面が残っている場合のみ地形着弾扱いとする
          hitSolidTerrain = !carved && !block.destroyed;
          stopPoint = h.point.clone();
          stopNormal = h.normal.clone();
          break;
        }
      } else {
        // 不壊地形（岩盤等）に着弾
        stopped = true;
        hitSolidTerrain = true;
        stopPoint = h.point.clone();
        stopNormal = h.normal.clone();
        break;
      }
    }

    const segEnd = stopped ? stopPoint : nextPos;

    // 2. 全敵ファイターへの線分CCD直撃判定（2v2味方誤射なし・反射なし）
    const hitThreshold = 0.92 + p.beamRadius;
    for (const target of fighters) {
      if (!target || target.hp <= 0 || isSameTeam(p.owner, target)) continue;
      if (p.hitFighterIds.has(target.id)) continue;

      const center = target.getCenterPosition();
      const segCheck = distancePointToSegment(center, prevPos, segEnd);
      if (segCheck.dist <= hitThreshold) {
        p.hitFighterIds.add(target.id);
        const impactPt = segCheck.closest;
        const pushVec = p.dir.clone().setY(0).normalize().multiplyScalar(16 * p.chargeRatio);
        target.receiveMagicDamage(p.owner, p.damage, pushVec, impactPt, vfx, sound, callbacks, true);
        vfx.spawnShockRing(impactPt, p.dir.clone().negate(), p.glowMat.color.getHex(), 0.4, 3.6, 0.28);
        // 敵直撃時は地形クレーターを絶対に生成しない（空中跡バグを根絶）
        stopped = true;
        hitFighter = true;
        hitSolidTerrain = false;
        stopPoint = impactPt.clone();
        break;
      }
    }

    // 3. ビーム先端＆尾の長さ更新
    const movedDist = prevPos.distanceTo(stopped ? stopPoint : nextPos);
    p.traveled += movedDist;
    p.mesh.position.copy(stopped ? stopPoint : nextPos);

    const tailLen = Math.max(1.6, Math.min(p.traveled, CONFIG.BEAM_TAIL_MAX_LEN));
    const pulse = 0.92 + Math.sin(p.age * 55.0) * 0.12;
    p.coreBeam.scale.set(p.beamRadius * 0.52 * pulse, p.beamRadius * 0.52 * pulse, tailLen);
    p.coreBeam.position.z = -tailLen * 0.5;
    p.auraBeam.scale.set(p.beamRadius * 1.18 * pulse, p.beamRadius * 1.18 * pulse, tailLen);
    p.auraBeam.position.z = -tailLen * 0.5;
    p.outerBeam.scale.set(p.beamRadius * 1.75 * pulse, p.beamRadius * 1.75 * pulse, tailLen * 0.94);
    p.outerBeam.position.z = -tailLen * 0.47;
    p.ringMesh.rotation.z += dt * 16.0;
    p.headMesh.rotation.z -= dt * 12.0;

    p.trailTimer -= dt;
    if (p.trailTimer <= 0) {
      p.trailTimer = 0.028;
      vfx.spawnSparks(p.mesh.position, p.glowMat.color.getHex(), 3, 5.5, 0.09, 2.0);
    }

    if (stopped || p.traveled >= p.maxTravel || p.life <= 0) {
      // 消滅時に一瞬だけ残光ビームを残して迫力を演出
      const residualStart = p.mesh.position.clone().addScaledVector(p.dir, -Math.min(tailLen, 16.0));
      vfx.spawnLaserBeam(
        residualStart,
        p.mesh.position,
        p.coreMat.color.getHex(),
        p.glowMat.color.getHex(),
        p.beamRadius * 0.95,
        0.24
      );
      // 実体表面が残っている地形（不壊岩盤等）に止まった時だけ石クレーター＆小石を生成
      if (hitSolidTerrain && !hitFighter) {
        vfx.spawnSurfaceCrater(stopPoint, stopNormal, 1.2 + p.chargeRatio * 1.3);
        vfx.spawnPersistentDebris(
          stopPoint,
          new THREE.Vector3(1.1, 0.6, 1.1),
          0x6b645c,
          stopNormal,
          Math.round(4 + p.chargeRatio * 5)
        );
      }
      this._removeProjectileAt(idx);
    }
  }
}
