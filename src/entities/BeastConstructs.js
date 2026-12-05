import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { mergeOrientedBoxesToGeometry } from '../stages/VoxelSculptor.js';
import { getThemeColors } from './FighterVisuals.js';

const _vTmp1 = new THREE.Vector3();
const _vTmp2 = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _WISP_BOX_GEO = new THREE.BoxGeometry(1, 1, 1);

function isSameTeam(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(a.team && a.team !== 'solo' && a.team === b.team);
}

function closestPointOnSegment(point, segA, segB) {
  _vTmp1.subVectors(segB, segA);
  const lenSq = _vTmp1.lengthSq();
  if (lenSq < 1e-6) return { dist: point.distanceTo(segA), closest: segA.clone(), t: 0 };
  _vTmp2.subVectors(point, segA);
  const t = THREE.MathUtils.clamp(_vTmp2.dot(_vTmp1) / lenSq, 0, 1);
  const closest = segA.clone().addScaledVector(_vTmp1, t);
  return { dist: point.distanceTo(closest), closest, t };
}

/**
 * 鳥・オオカミ・クマ共通：動物のリアルな毛並み・羽毛を一切邪魔せず、
 * キャラ本体の浮遊オーラと同テイストで敵味方だけを自然に識別できる「控えめな自色マイクロボクセル・ウィスプ」
 */
function createSubtleAuraWisps(themeCols, opts = {}) {
  const count = opts.count || 10;
  const radX = opts.radX || 0.55;
  const radY = opts.radY || 0.45;
  const radZ = opts.radZ || 0.65;
  const baseY = opts.baseY || 0.0;
  const baseSize = opts.baseSize || 0.045;

  const group = new THREE.Group();
  const matMid = new THREE.MeshBasicMaterial({
    color: themeCols.mid,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const matCore = new THREE.MeshBasicMaterial({
    color: themeCols.spark || themeCols.core || themeCols.mid,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const wisps = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(_WISP_BOX_GEO, i % 3 === 0 ? matCore : matMid);
    const sz = baseSize * (0.72 + (i % 4) * 0.22);
    m.scale.setScalar(sz);
    group.add(m);
    wisps.push({
      mesh: m,
      ang: (i / count) * Math.PI * 2,
      speed: 1.05 + (i % 5) * 0.24,
      bobSpeed: 2.1 + (i % 4) * 0.45,
      phase: i * 1.17,
      rScale: 0.78 + (i % 3) * 0.18,
      baseSz: sz,
    });
  }

  const update = (time) => {
    for (let i = 0; i < wisps.length; i++) {
      const w = wisps[i];
      const a = w.ang + time * w.speed;
      const b = Math.sin(time * w.bobSpeed + w.phase);
      w.mesh.position.set(
        Math.cos(a) * radX * w.rScale,
        baseY + b * radY,
        Math.sin(a) * radZ * w.rScale
      );
      w.mesh.rotation.set(time * 1.6 + w.phase, time * 2.1, w.phase);
      const pulse = 0.75 + 0.35 * Math.sin(time * 3.8 + w.phase);
      w.mesh.scale.setScalar(w.baseSz * pulse);
    }
  };

  return { group, update, mats: [matMid, matCore] };
}

// =============================================================================
// 1. 高密度マイクロボクセル鳥（3種：タカ・カラス・フクロウ、各75〜95キューブ級）
// =============================================================================
const BIRD_SPECIES = [
  {
    id: 'hawk',
    chestDark: 0x5c3419,
    chestMid: 0x7c4a26,
    bellyLight: 0xd8be96,
    backDark: 0x3f2310,
    wingCovert: 0x6b3e1f,
    wingPrimary: 0x452611,
    wingTip: 0x1e1108,
    headCol: 0xede6d8,
    headShade: 0xd5cbb8,
    beakCol: 0xd98a1c,
    beakTip: 0x26211d,
    eyeCol: 0xfacc15,
    talonCol: 0xb4771e,
    featherHex: 0xa67346,
    scale: 1.12,
    flapSpeed: 16.5,
  },
  {
    id: 'crow',
    chestDark: 0x11131a,
    chestMid: 0x1b1f2b,
    bellyLight: 0x252b3b,
    backDark: 0x0d1017,
    wingCovert: 0x181d29,
    wingPrimary: 0x111520,
    wingTip: 0x2d374f,
    headCol: 0x141822,
    headShade: 0x0f121a,
    beakCol: 0x303642,
    beakTip: 0x181b22,
    eyeCol: 0xdc2626,
    talonCol: 0x262a33,
    featherHex: 0x1e2433,
    scale: 1.04,
    flapSpeed: 19.5,
  },
  {
    id: 'owl',
    chestDark: 0x9b8770,
    chestMid: 0xc9b9a3,
    bellyLight: 0xefe7da,
    backDark: 0x695745,
    wingCovert: 0x8a745c,
    wingPrimary: 0x6a5642,
    wingTip: 0x423428,
    headCol: 0xe6dccb,
    headShade: 0xc2b29b,
    beakCol: 0xc27b1a,
    beakTip: 0x3b2c1a,
    eyeCol: 0xf59e0b,
    talonCol: 0x7c6954,
    featherHex: 0xd9cbb6,
    scale: 1.16,
    flapSpeed: 14.0,
  },
];

function createVoxelBirdRig(speciesIdx, themeCols) {
  const sp = BIRD_SPECIES[speciesIdx % BIRD_SPECIES.length];
  const root = new THREE.Group();
  const geos = [];
  const mats = [];

  const featherMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.06,
    flatShading: true,
  });
  mats.push(featherMat);

  const bodyBoxes = [
    { x: 0, y: 0.02, z: 0.14, w: 0.30, h: 0.24, d: 0.30, color: sp.chestMid, ao: 1.0 },
    { x: 0, y: 0.00, z: -0.06, w: 0.26, h: 0.21, d: 0.30, color: sp.chestDark, ao: 0.94 },
    { x: 0, y: -0.02, z: -0.24, w: 0.18, h: 0.14, d: 0.24, color: sp.backDark, ao: 0.88 },
    { x: 0, y: -0.09, z: 0.16, w: 0.24, h: 0.12, d: 0.28, color: sp.bellyLight, ao: 1.04 },
    { x: 0, y: -0.08, z: -0.04, w: 0.20, h: 0.10, d: 0.26, color: sp.bellyLight, ao: 0.98 },
    { x: -0.09, y: -0.06, z: 0.12, w: 0.10, h: 0.14, d: 0.30, color: sp.chestMid, ao: 0.96, rz: 0.24 },
    { x:  0.09, y: -0.06, z: 0.12, w: 0.10, h: 0.14, d: 0.30, color: sp.chestMid, ao: 0.96, rz: -0.24 },
    { x: 0, y: 0.12, z: 0.10, w: 0.26, h: 0.08, d: 0.28, color: sp.backDark, ao: 0.96, rx: -0.10 },
    { x: 0, y: 0.10, z: -0.08, w: 0.22, h: 0.07, d: 0.24, color: sp.wingCovert, ao: 0.92, rx: -0.14 },
    { x: -0.13, y: 0.09, z: 0.10, w: 0.11, h: 0.09, d: 0.26, color: sp.wingCovert, ao: 0.95, rz: 0.32 },
    { x:  0.13, y: 0.09, z: 0.10, w: 0.11, h: 0.09, d: 0.26, color: sp.wingCovert, ao: 0.95, rz: -0.32 },
    { x: 0, y: 0.08, z: 0.30, w: 0.22, h: 0.18, d: 0.16, color: sp.headShade, ao: 0.98, rx: -0.18 },
    { x: 0, y: 0.12, z: 0.35, w: 0.19, h: 0.15, d: 0.14, color: sp.headCol, ao: 1.02 },
    { x: 0, y: 0.13, z: 0.44, w: sp.id === 'owl' ? 0.28 : 0.20, h: sp.id === 'owl' ? 0.24 : 0.18, d: 0.22, color: sp.headCol, ao: 1.04 },
    { x: 0, y: 0.21, z: 0.42, w: sp.id === 'owl' ? 0.24 : 0.16, h: 0.07, d: 0.20, color: sp.headShade, ao: 1.0 },
    { x: -0.09, y: 0.18, z: 0.50, w: 0.07, h: 0.04, d: 0.10, color: sp.headShade, ao: 0.96, rz: -0.22 },
    { x:  0.09, y: 0.18, z: 0.50, w: 0.07, h: 0.04, d: 0.10, color: sp.headShade, ao: 0.96, rz:  0.22 },
    { x: -0.10, y: 0.14, z: 0.50, w: 0.045, h: 0.052, d: 0.055, color: 0x0f1217, ao: 0.85 },
    { x:  0.10, y: 0.14, z: 0.50, w: 0.045, h: 0.052, d: 0.055, color: 0x0f1217, ao: 0.85 },
    { x: -0.105, y: 0.142, z: 0.515, w: 0.036, h: 0.036, d: 0.036, color: sp.eyeCol, ao: 1.45 },
    { x:  0.105, y: 0.142, z: 0.515, w: 0.036, h: 0.036, d: 0.036, color: sp.eyeCol, ao: 1.45 },
    { x: 0, y: 0.11, z: 0.57, w: 0.09, h: 0.08, d: 0.11, color: sp.beakCol, ao: 1.04 },
    { x: 0, y: 0.09, z: 0.65, w: 0.068, h: 0.068, d: 0.10, color: sp.beakCol, ao: 1.0, rx: 0.26 },
    { x: 0, y: 0.045, z: 0.70, w: 0.046, h: 0.078, d: 0.06, color: sp.beakTip, ao: 0.92, rx: 0.58 },
    { x: 0, y: 0.065, z: 0.60, w: 0.058, h: 0.036, d: 0.10, color: sp.beakTip, ao: 0.90 },
    { x: -0.09, y: -0.14, z: -0.02, w: 0.07, h: 0.10, d: 0.12, color: sp.chestDark, ao: 0.90 },
    { x:  0.09, y: -0.14, z: -0.02, w: 0.07, h: 0.10, d: 0.12, color: sp.chestDark, ao: 0.90 },
    { x: -0.09, y: -0.19, z: -0.08, w: 0.055, h: 0.05, d: 0.14, color: sp.talonCol, ao: 0.95 },
    { x:  0.09, y: -0.19, z: -0.08, w: 0.055, h: 0.05, d: 0.14, color: sp.talonCol, ao: 0.95 },
  ];

  if (sp.id === 'owl') {
    bodyBoxes.push(
      { x: -0.08, y: 0.14, z: 0.54, w: 0.13, h: 0.14, d: 0.04, color: sp.bellyLight, ao: 1.06 },
      { x:  0.08, y: 0.14, z: 0.54, w: 0.13, h: 0.14, d: 0.04, color: sp.bellyLight, ao: 1.06 },
      { x: -0.12, y: 0.27, z: 0.42, w: 0.07, h: 0.12, d: 0.07, color: sp.wingPrimary, ao: 0.96, rz: 0.30, rx: -0.16 },
      { x:  0.12, y: 0.27, z: 0.42, w: 0.07, h: 0.12, d: 0.07, color: sp.wingPrimary, ao: 0.96, rz: -0.30, rx: -0.16 }
    );
  }

  for (let t = -3; t <= 3; t++) {
    const frac = t / 3;
    const len = 0.44 - Math.abs(frac) * 0.09;
    bodyBoxes.push({
      x: frac * 0.18,
      y: 0.01 - Math.abs(frac) * 0.015,
      z: -0.38 - len * 0.42,
      w: 0.075,
      h: 0.028,
      d: len,
      color: Math.abs(t) % 2 === 0 ? sp.wingPrimary : sp.wingTip,
      ao: 0.90 + (1 - Math.abs(frac)) * 0.08,
      ry: frac * 0.32,
      rx: -0.06,
    });
  }

  const bodyGeo = mergeOrientedBoxesToGeometry(bodyBoxes);
  geos.push(bodyGeo);
  root.add(new THREE.Mesh(bodyGeo, featherMat));

  const buildWing = (side) => {
    const innerPivot = new THREE.Group();
    innerPivot.position.set(side * 0.14, 0.06, 0.12);

    const innerBoxes = [
      { x: side * 0.24, y: 0.02, z: 0.09, w: 0.50, h: 0.085, d: 0.15, color: sp.backDark, ao: 0.98, ry: side * -0.08 },
      { x: side * 0.25, y: 0.01, z: -0.01, w: 0.50, h: 0.06, d: 0.18, color: sp.wingCovert, ao: 0.96 },
    ];
    for (let f = 0; f < 7; f++) {
      const fx = 0.05 + f * 0.074;
      innerBoxes.push({
        x: side * fx,
        y: -0.01 - (f % 2) * 0.008,
        z: -0.14 - (f * 0.008),
        w: 0.076,
        h: 0.026,
        d: 0.34 - f * 0.01,
        color: f % 2 === 0 ? sp.wingPrimary : sp.wingCovert,
        ao: 0.92 + (f / 7) * 0.06,
        ry: side * (-0.06 - f * 0.015),
      });
    }
    const innerGeo = mergeOrientedBoxesToGeometry(innerBoxes);
    geos.push(innerGeo);
    innerPivot.add(new THREE.Mesh(innerGeo, featherMat));

    const outerPivot = new THREE.Group();
    outerPivot.position.set(side * 0.49, 0.0, 0.04);
    const outerBoxes = [
      { x: side * 0.22, y: 0.015, z: 0.02, w: 0.46, h: 0.065, d: 0.12, color: sp.wingPrimary, ao: 0.98, ry: side * -0.14 },
    ];
    for (let p = 0; p < 6; p++) {
      const frac = p / 5;
      const fLen = 0.42 + (1 - Math.abs(frac - 0.35)) * 0.20;
      const spreadAng = -0.12 + frac * 0.58;
      outerBoxes.push({
        x: side * (0.14 + frac * 0.38),
        y: (p % 2) * 0.008 - frac * 0.01,
        z: -0.04 - frac * 0.16,
        w: 0.068 - frac * 0.014,
        h: 0.024,
        d: fLen,
        color: p < 2 ? sp.wingTip : (p % 2 === 0 ? sp.wingPrimary : sp.wingTip),
        ao: 0.90 + (1 - frac) * 0.08,
        ry: side * (Math.PI * 0.36 - spreadAng),
      });
    }
    const outerGeo = mergeOrientedBoxesToGeometry(outerBoxes);
    geos.push(outerGeo);
    outerPivot.add(new THREE.Mesh(outerGeo, featherMat));

    innerPivot.add(outerPivot);
    root.add(innerPivot);
    return { innerPivot, outerPivot };
  };

  const leftWing = buildWing(-1);
  const rightWing = buildWing(1);

  const wisps = createSubtleAuraWisps(themeCols, {
    count: 7,
    radX: 0.68,
    radY: 0.28,
    radZ: 0.56,
    baseY: 0.0,
    baseSize: 0.036,
  });
  root.add(wisps.group);
  mats.push(...wisps.mats);

  root.scale.setScalar(sp.scale);
  return { root, leftWing, rightWing, wisps, species: sp, geos, mats };
}

// =============================================================================
// 2. 高密度多関節キューブ大蛇ムチ（16節八角断面鱗＋リアル毒蛇頭＆湾曲毒牙）
// =============================================================================
function createSnakeWhipRig(themeCols) {
  const root = new THREE.Group();
  const geos = [];
  const mats = [];

  const scaleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.16,
    flatShading: true,
  });
  mats.push(scaleMat);

  const segCount = 16;
  const segments = [];
  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const thick = THREE.MathUtils.lerp(0.28, 0.17, t) * (1 + Math.sin(t * Math.PI) * 0.26);
    const len = 0.86;
    const isBand = i % 2 === 0;
    const mainCol = isBand ? 0x164e2e : 0x1e3f28;
    const bandCol = i % 3 === 0 ? 0x0d2818 : 0x2d6a42;
    const segBoxes = [
      { x: 0, y: 0, z: 0, w: thick, h: thick * 0.88, d: len, color: mainCol, ao: 0.96 },
      { x: 0, y: 0, z: 0, w: thick * 0.82, h: thick * 0.82, d: len * 0.96, color: bandCol, ao: 0.92, rz: Math.PI * 0.25 },
      { x: 0, y: thick * 0.44, z: 0, w: thick * 0.52, h: 0.045, d: len * 0.56, color: isBand ? 0x3f8f52 : 0x143622, ao: 1.08, ry: 0.14 },
      { x: 0, y: thick * 0.47, z: 0, w: thick * 0.30, h: 0.032, d: len * 0.34, color: isBand ? 0x86efac : 0x2d6a42, ao: 1.12 },
      { x: 0, y: -thick * 0.42, z: -len * 0.22, w: thick * 0.68, h: 0.045, d: len * 0.40, color: 0xbfd89e, ao: 0.94 },
      { x: 0, y: -thick * 0.42, z:  len * 0.22, w: thick * 0.68, h: 0.045, d: len * 0.40, color: 0xa7c485, ao: 0.90 },
    ];
    const g = mergeOrientedBoxesToGeometry(segBoxes);
    geos.push(g);
    const m = new THREE.Mesh(g, scaleMat);
    m.frustumCulled = false;
    root.add(m);
    segments.push(m);
  }

  const headGroup = new THREE.Group();
  const upperJawBoxes = [
    { x: -0.14, y: 0.06, z: 0.06, w: 0.24, h: 0.19, d: 0.32, color: 0x133822, ao: 0.96, ry: -0.26 },
    { x:  0.14, y: 0.06, z: 0.06, w: 0.24, h: 0.19, d: 0.32, color: 0x133822, ao: 0.96, ry:  0.26 },
    { x: 0, y: 0.09, z: 0.12, w: 0.32, h: 0.16, d: 0.38, color: 0x184b2c, ao: 1.02 },
    { x: 0, y: 0.06, z: 0.42, w: 0.24, h: 0.13, d: 0.30, color: 0x1f5f38, ao: 1.04 },
    { x: 0, y: 0.05, z: 0.58, w: 0.16, h: 0.10, d: 0.14, color: 0x184b2c, ao: 1.0 },
    { x: -0.16, y: 0.17, z: 0.28, w: 0.10, h: 0.06, d: 0.20, color: 0x0f2d1b, ao: 0.95, rz: -0.22 },
    { x:  0.16, y: 0.17, z: 0.28, w: 0.10, h: 0.06, d: 0.20, color: 0x0f2d1b, ao: 0.95, rz:  0.22 },
    { x: -0.16, y: 0.11, z: 0.30, w: 0.08, h: 0.085, d: 0.11, color: 0xfacc15, ao: 1.48 },
    { x:  0.16, y: 0.11, z: 0.30, w: 0.08, h: 0.085, d: 0.11, color: 0xfacc15, ao: 1.48 },
    { x: -0.19, y: 0.11, z: 0.31, w: 0.025, h: 0.075, d: 0.032, color: 0x090d10, ao: 0.8 },
    { x:  0.19, y: 0.11, z: 0.31, w: 0.025, h: 0.075, d: 0.032, color: 0x090d10, ao: 0.8 },
    { x: 0, y: 0.18, z: 0.22, w: 0.14, h: 0.04, d: 0.24, color: 0x4ade80, ao: 1.12 },
    { x: 0, y: -0.01, z: 0.32, w: 0.20, h: 0.04, d: 0.38, color: 0x7f1d1d, ao: 1.0 },
    { x: -0.09, y: -0.09, z: 0.52, w: 0.046, h: 0.14, d: 0.046, color: 0xf8fafc, ao: 1.25, rx: 0.18 },
    { x:  0.09, y: -0.09, z: 0.52, w: 0.046, h: 0.14, d: 0.046, color: 0xf8fafc, ao: 1.25, rx: 0.18 },
    { x: -0.09, y: -0.19, z: 0.50, w: 0.032, h: 0.10, d: 0.032, color: 0x4ade80, ao: 1.42, rx: -0.25 },
    { x:  0.09, y: -0.19, z: 0.50, w: 0.032, h: 0.10, d: 0.032, color: 0x4ade80, ao: 1.42, rx: -0.25 },
  ];
  const upperGeo = mergeOrientedBoxesToGeometry(upperJawBoxes);
  geos.push(upperGeo);
  const upperJaw = new THREE.Mesh(upperGeo, scaleMat);
  headGroup.add(upperJaw);

  const lowerJawPivot = new THREE.Group();
  lowerJawPivot.position.set(0, -0.03, 0.04);
  const lowerJawBoxes = [
    { x: 0, y: -0.05, z: 0.24, w: 0.24, h: 0.09, d: 0.46, color: 0x184b2c, ao: 0.94 },
    { x: 0, y: -0.09, z: 0.24, w: 0.18, h: 0.04, d: 0.42, color: 0xbfd89e, ao: 0.96 },
    { x: 0, y: 0.01, z: 0.26, w: 0.18, h: 0.04, d: 0.38, color: 0x991b1b, ao: 1.05 },
    { x: -0.07, y: 0.04, z: 0.42, w: 0.03, h: 0.06, d: 0.03, color: 0xf1f5f9, ao: 1.2 },
    { x:  0.07, y: 0.04, z: 0.42, w: 0.03, h: 0.06, d: 0.03, color: 0xf1f5f9, ao: 1.2 },
    { x: 0, y: 0.02, z: 0.54, w: 0.032, h: 0.018, d: 0.22, color: 0xdc2626, ao: 1.2 },
    { x: -0.04, y: 0.02, z: 0.70, w: 0.024, h: 0.016, d: 0.16, color: 0xef4444, ao: 1.3, ry: -0.26 },
    { x:  0.04, y: 0.02, z: 0.70, w: 0.024, h: 0.016, d: 0.16, color: 0xef4444, ao: 1.3, ry:  0.26 },
  ];
  const lowerGeo = mergeOrientedBoxesToGeometry(lowerJawBoxes);
  geos.push(lowerGeo);
  lowerJawPivot.add(new THREE.Mesh(lowerGeo, scaleMat));
  headGroup.add(lowerJawPivot);

  headGroup.frustumCulled = false;
  root.add(headGroup);

  return { root, segments, headGroup, upperJaw, lowerJawPivot, geos, mats };
}

// =============================================================================
// 3. 高密度マイクロボクセル召喚獣：オオカミ（約95キューブ級）＆ 巨熊（約130キューブ級）
// =============================================================================
function createOverheadHpBar(themeHex) {
  const group = new THREE.Group();
  const bgGeo = new THREE.PlaneGeometry(1.14, 0.13);
  const bgMat = new THREE.MeshBasicMaterial({ color: 0x0b111c, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false });
  group.add(new THREE.Mesh(bgGeo, bgMat));

  const fillGeo = new THREE.PlaneGeometry(1.06, 0.08);
  fillGeo.translate(0.53, 0, 0);
  const fillMat = new THREE.MeshBasicMaterial({ color: themeHex, side: THREE.DoubleSide, depthWrite: false });
  const fillMesh = new THREE.Mesh(fillGeo, fillMat);
  fillMesh.position.set(-0.53, 0, 0.01);
  group.add(fillMesh);

  return { group, fillMesh, fillMat, geos: [bgGeo, fillGeo], mats: [bgMat, fillMat] };
}

function createVoxelWolfRig(themeCols) {
  const root = new THREE.Group();
  const geos = [];
  const mats = [];

  const furMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.04,
    flatShading: true,
  });
  mats.push(furMat);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.78, 0);
  root.add(bodyPivot);

  const bodyBoxes = [
    { x: 0, y: 0.08, z: 0.28, w: 0.50, h: 0.44, d: 0.46, color: 0x525d6b, ao: 0.98 },
    { x: -0.18, y: 0.14, z: 0.30, w: 0.20, h: 0.34, d: 0.38, color: 0x3e4754, ao: 0.94, rz: 0.16 },
    { x:  0.18, y: 0.14, z: 0.30, w: 0.20, h: 0.34, d: 0.38, color: 0x3e4754, ao: 0.94, rz: -0.16 },
    { x: 0, y: -0.09, z: 0.32, w: 0.36, h: 0.20, d: 0.42, color: 0xcbd5e1, ao: 1.04 },
    { x: 0, y: 0.14, z: 0.50, w: 0.46, h: 0.38, d: 0.24, color: 0x64748b, ao: 1.02, rx: -0.20 },
    { x: -0.16, y: 0.16, z: 0.48, w: 0.18, h: 0.28, d: 0.22, color: 0x94a3b8, ao: 1.02, ry: 0.28, rz: 0.18 },
    { x:  0.16, y: 0.16, z: 0.48, w: 0.18, h: 0.28, d: 0.22, color: 0x94a3b8, ao: 1.02, ry: -0.28, rz: -0.18 },
    { x: 0, y: 0.30, z: 0.38, w: 0.30, h: 0.12, d: 0.36, color: 0x2c3440, ao: 0.90, rx: -0.14 },
    { x: 0, y: 0.08, z: -0.08, w: 0.40, h: 0.32, d: 0.36, color: 0x475569, ao: 0.95 },
    { x: 0, y: -0.05, z: -0.06, w: 0.30, h: 0.12, d: 0.32, color: 0xb8c4d0, ao: 0.98 },
    { x: 0, y: 0.06, z: -0.36, w: 0.42, h: 0.36, d: 0.36, color: 0x3e4754, ao: 0.93, rx: 0.08 },
    { x: 0, y: 0.24, z: 0.04, w: 0.26, h: 0.09, d: 0.84, color: 0x272f3a, ao: 0.88 },
    { x: 0, y: 0.20, z: -0.34, w: 0.32, h: 0.10, d: 0.30, color: 0x333c48, ao: 0.90, rx: 0.16 },
  ];
  const bodyGeo = mergeOrientedBoxesToGeometry(bodyBoxes);
  geos.push(bodyGeo);
  bodyPivot.add(new THREE.Mesh(bodyGeo, furMat));

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.24, 0.56);
  const headBoxes = [
    { x: 0, y: 0.07, z: 0.10, w: 0.34, h: 0.28, d: 0.32, color: 0x525d6b, ao: 1.0 },
    { x: 0, y: 0.16, z: 0.12, w: 0.26, h: 0.10, d: 0.28, color: 0x333c48, ao: 0.96 },
    { x: -0.17, y: 0.00, z: 0.10, w: 0.10, h: 0.16, d: 0.22, color: 0xcbd5e1, ao: 1.04, ry: -0.22 },
    { x:  0.17, y: 0.00, z: 0.10, w: 0.10, h: 0.16, d: 0.22, color: 0xcbd5e1, ao: 1.04, ry:  0.22 },
    { x: 0, y: 0.02, z: 0.32, w: 0.22, h: 0.15, d: 0.22, color: 0x64748b, ao: 1.02 },
    { x: 0, y: 0.01, z: 0.46, w: 0.16, h: 0.12, d: 0.18, color: 0x94a3b8, ao: 1.04 },
    { x: 0, y: 0.07, z: 0.38, w: 0.11, h: 0.05, d: 0.26, color: 0x3e4754, ao: 0.95, rx: 0.08 },
    { x: 0, y: 0.03, z: 0.56, w: 0.10, h: 0.08, d: 0.07, color: 0x0b0f17, ao: 0.82 },
    { x: -0.12, y: 0.27, z: 0.04, w: 0.10, h: 0.20, d: 0.09, color: 0x2c3440, ao: 0.96, rz: 0.14, rx: -0.10 },
    { x:  0.12, y: 0.27, z: 0.04, w: 0.10, h: 0.20, d: 0.09, color: 0x2c3440, ao: 0.96, rz: -0.14, rx: -0.10 },
    { x: -0.12, y: 0.25, z: 0.075, w: 0.055, h: 0.13, d: 0.04, color: 0xcbd5e1, ao: 1.04, rz: 0.14 },
    { x:  0.12, y: 0.25, z: 0.075, w: 0.055, h: 0.13, d: 0.04, color: 0xcbd5e1, ao: 1.04, rz: -0.14 },
    { x: -0.11, y: 0.15, z: 0.24, w: 0.08, h: 0.04, d: 0.08, color: 0x272f3a, ao: 0.90, rz: -0.18 },
    { x:  0.11, y: 0.15, z: 0.24, w: 0.08, h: 0.04, d: 0.08, color: 0x272f3a, ao: 0.90, rz:  0.18 },
    { x: -0.12, y: 0.11, z: 0.25, w: 0.06, h: 0.048, d: 0.05, color: 0xfef08a, ao: 1.48 },
    { x:  0.12, y: 0.11, z: 0.25, w: 0.06, h: 0.048, d: 0.05, color: 0xfef08a, ao: 1.48 },
  ];
  const headGeo = mergeOrientedBoxesToGeometry(headBoxes);
  geos.push(headGeo);
  headPivot.add(new THREE.Mesh(headGeo, furMat));

  const jawPivot = new THREE.Group();
  jawPivot.position.set(0, -0.05, 0.20);
  const jawBoxes = [
    { x: 0, y: -0.04, z: 0.15, w: 0.16, h: 0.075, d: 0.30, color: 0xcbd5e1, ao: 0.96 },
    { x: 0, y: 0.005, z: 0.15, w: 0.11, h: 0.025, d: 0.24, color: 0x991b1b, ao: 1.0 },
    { x: -0.06, y: 0.025, z: 0.26, w: 0.032, h: 0.06, d: 0.032, color: 0xffffff, ao: 1.25 },
    { x:  0.06, y: 0.025, z: 0.26, w: 0.032, h: 0.06, d: 0.032, color: 0xffffff, ao: 1.25 },
  ];
  const jawGeo = mergeOrientedBoxesToGeometry(jawBoxes);
  geos.push(jawGeo);
  jawPivot.add(new THREE.Mesh(jawGeo, furMat));
  headPivot.add(jawPivot);
  bodyPivot.add(headPivot);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.12, -0.52);
  const tailBoxes = [
    { x: 0, y: 0.00, z: -0.14, w: 0.14, h: 0.14, d: 0.22, color: 0x3e4754, ao: 0.94, rx: -0.12 },
    { x: 0, y: -0.03, z: -0.32, w: 0.18, h: 0.18, d: 0.24, color: 0x525d6b, ao: 0.96, rx: -0.18 },
    { x: 0, y: -0.07, z: -0.50, w: 0.15, h: 0.15, d: 0.22, color: 0x94a3b8, ao: 1.0, rx: -0.12 },
    { x: 0, y: -0.09, z: -0.64, w: 0.10, h: 0.10, d: 0.16, color: 0xe2e8f0, ao: 1.08 },
  ];
  const tailGeo = mergeOrientedBoxesToGeometry(tailBoxes);
  geos.push(tailGeo);
  tailPivot.add(new THREE.Mesh(tailGeo, furMat));
  bodyPivot.add(tailPivot);

  const frontUpperGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.16, z: 0, w: 0.17, h: 0.34, d: 0.19, color: 0x475569, ao: 0.94, rx: 0.12 },
  ]);
  const frontLowerGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.17, z: 0.01, w: 0.12, h: 0.34, d: 0.13, color: 0x64748b, ao: 0.96, rx: -0.08 },
    { x: 0, y: -0.35, z: 0.05, w: 0.13, h: 0.10, d: 0.19, color: 0xdbe3ec, ao: 1.04 },
    { x: -0.04, y: -0.38, z: 0.14, w: 0.03, h: 0.04, d: 0.05, color: 0x1e293b, ao: 0.9 },
    { x:  0.04, y: -0.38, z: 0.14, w: 0.03, h: 0.04, d: 0.05, color: 0x1e293b, ao: 0.9 },
  ]);
  const backUpperGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.15, z: -0.02, w: 0.19, h: 0.34, d: 0.24, color: 0x3e4754, ao: 0.93, rx: -0.24 },
  ]);
  const backLowerGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.11, z: -0.06, w: 0.13, h: 0.24, d: 0.14, color: 0x525d6b, ao: 0.95, rx: 0.42 },
    { x: 0, y: -0.27, z: -0.02, w: 0.11, h: 0.20, d: 0.12, color: 0x94a3b8, ao: 0.98, rx: -0.18 },
    { x: 0, y: -0.37, z: 0.04, w: 0.13, h: 0.10, d: 0.18, color: 0xdbe3ec, ao: 1.04 },
  ]);
  geos.push(frontUpperGeo, frontLowerGeo, backUpperGeo, backLowerGeo);

  const mkLimb = (x, y, z, upGeo, lowGeo, lowY) => {
    const hip = new THREE.Group();
    hip.position.set(x, y, z);
    hip.add(new THREE.Mesh(upGeo, furMat));
    const knee = new THREE.Group();
    knee.position.set(0, lowY, 0);
    knee.add(new THREE.Mesh(lowGeo, furMat));
    hip.add(knee);
    bodyPivot.add(hip);
    return { hip, knee };
  };

  const legs = {
    fl: mkLimb(-0.20, -0.04,  0.34, frontUpperGeo, frontLowerGeo, -0.30),
    fr: mkLimb( 0.20, -0.04,  0.34, frontUpperGeo, frontLowerGeo, -0.30),
    bl: mkLimb(-0.19, -0.04, -0.36, backUpperGeo, backLowerGeo, -0.29),
    br: mkLimb( 0.19, -0.04, -0.36, backUpperGeo, backLowerGeo, -0.29),
  };

  const wisps = createSubtleAuraWisps(themeCols, {
    count: 8,
    radX: 0.65,
    radY: 0.45,
    radZ: 0.85,
    baseY: 0.72,
    baseSize: 0.042,
  });
  root.add(wisps.group);
  mats.push(...wisps.mats);

  const hpBar = createOverheadHpBar(themeCols.mid);
  hpBar.group.position.set(0, 1.62, 0);
  root.add(hpBar.group);
  geos.push(...hpBar.geos);
  mats.push(...hpBar.mats);

  return { root, bodyPivot, headPivot, jawPivot, tailPivot, legs, wisps, hpBar, furMat, geos, mats };
}

function createVoxelBearRig(themeCols) {
  const root = new THREE.Group();
  const geos = [];
  const mats = [];

  const furMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
    flatShading: true,
  });
  mats.push(furMat);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 1.12, 0);
  root.add(bodyPivot);

  const bodyBoxes = [
    { x: 0, y: 0.30, z: 0.40, w: 1.32, h: 1.06, d: 0.92, color: 0x432614, ao: 0.98 },
    { x: 0, y: 0.76, z: 0.36, w: 1.06, h: 0.36, d: 0.72, color: 0x331c0e, ao: 0.92, rx: -0.10 },
    { x: 0, y: 0.92, z: 0.34, w: 0.78, h: 0.18, d: 0.48, color: 0x29160a, ao: 0.88 },
    { x: 0, y: 0.14, z: 0.84, w: 1.04, h: 0.72, d: 0.24, color: 0x52301a, ao: 1.02 },
    { x: -0.58, y: 0.34, z: 0.42, w: 0.30, h: 0.84, d: 0.76, color: 0x3a2010, ao: 0.95, rz: 0.10 },
    { x:  0.58, y: 0.34, z: 0.42, w: 0.30, h: 0.84, d: 0.76, color: 0x3a2010, ao: 0.95, rz: -0.10 },
    { x: 0, y: 0.22, z: -0.18, w: 1.28, h: 0.98, d: 0.76, color: 0x4d2c17, ao: 0.96 },
    { x: 0, y: -0.14, z: -0.10, w: 1.06, h: 0.34, d: 0.92, color: 0x361e0f, ao: 0.88 },
    { x: 0, y: 0.18, z: -0.68, w: 1.16, h: 0.92, d: 0.62, color: 0x432614, ao: 0.94, rx: 0.10 },
    { x: 0, y: 0.62, z: -0.24, w: 0.96, h: 0.22, d: 0.86, color: 0x5e3820, ao: 0.98 },
    { x: 0, y: 0.42, z: 0.88, w: 0.92, h: 0.68, d: 0.32, color: 0x3a2010, ao: 0.96 },
    { x: 0, y: 0.28, z: -1.04, w: 0.28, h: 0.24, d: 0.22, color: 0x2d180c, ao: 0.88 },
  ];
  const bodyGeo = mergeOrientedBoxesToGeometry(bodyBoxes);
  geos.push(bodyGeo);
  bodyPivot.add(new THREE.Mesh(bodyGeo, furMat));

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.48, 1.02);
  const headBoxes = [
    { x: 0, y: 0.08, z: 0.16, w: 0.82, h: 0.70, d: 0.62, color: 0x432614, ao: 1.0 },
    { x: 0, y: 0.38, z: 0.14, w: 0.64, h: 0.18, d: 0.50, color: 0x331c0e, ao: 0.95 },
    { x: -0.40, y: -0.02, z: 0.18, w: 0.18, h: 0.44, d: 0.44, color: 0x52301a, ao: 1.02, ry: -0.18 },
    { x:  0.40, y: -0.02, z: 0.18, w: 0.18, h: 0.44, d: 0.44, color: 0x52301a, ao: 1.02, ry:  0.18 },
    { x: 0, y: -0.02, z: 0.52, w: 0.46, h: 0.34, d: 0.34, color: 0x7c563a, ao: 1.05 },
    { x: 0, y: -0.03, z: 0.70, w: 0.36, h: 0.26, d: 0.20, color: 0x8f6749, ao: 1.06 },
    { x: 0, y: 0.14, z: 0.50, w: 0.28, h: 0.10, d: 0.34, color: 0x3a2010, ao: 0.94, rx: 0.12 },
    { x: 0, y: 0.04, z: 0.82, w: 0.22, h: 0.16, d: 0.10, color: 0x0b0e14, ao: 0.82 },
    { x: -0.34, y: 0.42, z: 0.08, w: 0.22, h: 0.22, d: 0.14, color: 0x2d180c, ao: 0.94 },
    { x:  0.34, y: 0.42, z: 0.08, w: 0.22, h: 0.22, d: 0.14, color: 0x2d180c, ao: 0.94 },
    { x: -0.34, y: 0.41, z: 0.13, w: 0.12, h: 0.12, d: 0.05, color: 0x7c563a, ao: 1.02 },
    { x:  0.34, y: 0.41, z: 0.13, w: 0.12, h: 0.12, d: 0.05, color: 0x7c563a, ao: 1.02 },
    { x: -0.22, y: 0.22, z: 0.44, w: 0.18, h: 0.08, d: 0.12, color: 0x29160a, ao: 0.90, rz: -0.14 },
    { x:  0.22, y: 0.22, z: 0.44, w: 0.18, h: 0.08, d: 0.12, color: 0x29160a, ao: 0.90, rz:  0.14 },
    { x: -0.22, y: 0.15, z: 0.46, w: 0.095, h: 0.08, d: 0.07, color: 0xfef08a, ao: 1.45 },
    { x:  0.22, y: 0.15, z: 0.46, w: 0.095, h: 0.08, d: 0.07, color: 0xfef08a, ao: 1.45 },
    { x: -0.13, y: -0.18, z: 0.68, w: 0.055, h: 0.11, d: 0.055, color: 0xf8fafc, ao: 1.25 },
    { x:  0.13, y: -0.18, z: 0.68, w: 0.055, h: 0.11, d: 0.055, color: 0xf8fafc, ao: 1.25 },
  ];
  const headGeo = mergeOrientedBoxesToGeometry(headBoxes);
  geos.push(headGeo);
  headPivot.add(new THREE.Mesh(headGeo, furMat));

  const jawPivot = new THREE.Group();
  jawPivot.position.set(0, -0.18, 0.42);
  const jawBoxes = [
    { x: 0, y: -0.06, z: 0.18, w: 0.38, h: 0.14, d: 0.36, color: 0x6b482e, ao: 0.95 },
    { x: 0, y: 0.01, z: 0.16, w: 0.28, h: 0.04, d: 0.28, color: 0x991b1b, ao: 1.02 },
    { x: -0.12, y: 0.05, z: 0.30, w: 0.055, h: 0.10, d: 0.055, color: 0xffffff, ao: 1.25 },
    { x:  0.12, y: 0.05, z: 0.30, w: 0.055, h: 0.10, d: 0.055, color: 0xffffff, ao: 1.25 },
  ];
  const jawGeo = mergeOrientedBoxesToGeometry(jawBoxes);
  geos.push(jawGeo);
  jawPivot.add(new THREE.Mesh(jawGeo, furMat));
  headPivot.add(jawPivot);
  bodyPivot.add(headPivot);

  const frontUpperGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.26, z: 0, w: 0.48, h: 0.56, d: 0.50, color: 0x3a2010, ao: 0.94 },
    { x: 0, y: -0.18, z: 0.06, w: 0.42, h: 0.38, d: 0.44, color: 0x4d2c17, ao: 0.98 },
  ]);
  const frontLowerBoxes = [
    { x: 0, y: -0.26, z: 0.03, w: 0.42, h: 0.52, d: 0.44, color: 0x2d180c, ao: 0.92 },
    { x: 0, y: -0.52, z: 0.12, w: 0.48, h: 0.18, d: 0.56, color: 0x241309, ao: 0.88 },
  ];
  for (let c = -2; c <= 2; c++) {
    const cx = c * 0.095;
    const cz = 0.42 - Math.abs(c) * 0.03;
    frontLowerBoxes.push(
      { x: cx, y: -0.54, z: cz, w: 0.052, h: 0.075, d: 0.16, color: 0xfef3c7, ao: 1.18, rx: 0.20 },
      { x: cx, y: -0.59, z: cz + 0.09, w: 0.038, h: 0.07, d: 0.08, color: 0xe7d8b1, ao: 1.05, rx: 0.65 }
    );
  }
  const frontLowerGeo = mergeOrientedBoxesToGeometry(frontLowerBoxes);

  const backUpperGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.25, z: -0.02, w: 0.50, h: 0.54, d: 0.56, color: 0x432614, ao: 0.94, rx: -0.14 },
  ]);
  const backLowerGeo = mergeOrientedBoxesToGeometry([
    { x: 0, y: -0.24, z: -0.02, w: 0.40, h: 0.48, d: 0.44, color: 0x2d180c, ao: 0.90, rx: 0.16 },
    { x: 0, y: -0.49, z: 0.08, w: 0.46, h: 0.18, d: 0.56, color: 0x241309, ao: 0.88 },
  ]);
  geos.push(frontUpperGeo, frontLowerGeo, backUpperGeo, backLowerGeo);

  const mkBearLimb = (x, y, z, upGeo, lowGeo, lowY) => {
    const hip = new THREE.Group();
    hip.position.set(x, y, z);
    hip.add(new THREE.Mesh(upGeo, furMat));
    const knee = new THREE.Group();
    knee.position.set(0, lowY, 0);
    knee.add(new THREE.Mesh(lowGeo, furMat));
    hip.add(knee);
    bodyPivot.add(hip);
    return { hip, knee };
  };

  const legs = {
    fl: mkBearLimb(-0.56, -0.04,  0.54, frontUpperGeo, frontLowerGeo, -0.48),
    fr: mkBearLimb( 0.56, -0.04,  0.54, frontUpperGeo, frontLowerGeo, -0.48),
    bl: mkBearLimb(-0.54, -0.06, -0.58, backUpperGeo, backLowerGeo, -0.46),
    br: mkBearLimb( 0.54, -0.06, -0.58, backUpperGeo, backLowerGeo, -0.46),
  };

  const wisps = createSubtleAuraWisps(themeCols, {
    count: 11,
    radX: 1.25,
    radY: 0.82,
    radZ: 1.45,
    baseY: 1.25,
    baseSize: 0.056,
  });
  root.add(wisps.group);
  mats.push(...wisps.mats);

  const hpBar = createOverheadHpBar(themeCols.mid);
  hpBar.group.position.set(0, 2.75, 0);
  hpBar.group.scale.setScalar(1.38);
  root.add(hpBar.group);
  geos.push(...hpBar.geos);
  mats.push(...hpBar.mats);

  return { root, bodyPivot, headPivot, jawPivot, legs, wisps, hpBar, furMat, geos, mats };
}

// =============================================================================
// BeastConstructManager：鳥・視点追従大蛇ムチ・高密度召喚獣（狼/熊）統括
// =============================================================================
export class BeastConstructManager {
  constructor(scene) {
    this.scene = scene;
    this.birds = [];
    this.snakes = [];
    this.summons = [];
    this._seq = 1;
    this._elapsed = 0;
  }

  clear() {
    for (let i = this.birds.length - 1; i >= 0; i--) this._disposeBird(this.birds[i]);
    this.birds.length = 0;
    for (let i = this.snakes.length - 1; i >= 0; i--) this._disposeSnake(this.snakes[i]);
    this.snakes.length = 0;
    for (let i = this.summons.length - 1; i >= 0; i--) this._disposeSummon(this.summons[i]);
    this.summons.length = 0;
  }

  _disposeBird(b) {
    if (!b) return;
    b.destroyed = true;
    if (b.rig) {
      this.scene.remove(b.rig.root);
      b.rig.geos.forEach((g) => g.dispose());
      b.rig.mats.forEach((m) => m.dispose());
    }
  }

  _disposeSnake(s) {
    if (!s) return;
    s.destroyed = true;
    if (s.rig) {
      this.scene.remove(s.rig.root);
      s.rig.geos.forEach((g) => g.dispose());
      s.rig.mats.forEach((m) => m.dispose());
    }
  }

  _disposeSummon(sm) {
    if (!sm) return;
    sm.destroyed = true;
    if (sm.rig) {
      this.scene.remove(sm.rig.root);
      sm.rig.geos.forEach((g) => g.dispose());
      sm.rig.mats.forEach((m) => m.dispose());
    }
  }

  spawnBird(owner, origin, dir, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;
    const theme = owner.theme || 'blue';
    const cols = getThemeColors(theme);
    const speciesIdx = typeof opts.speciesIdx === 'number' ? opts.speciesIdx : (this._seq % BIRD_SPECIES.length);
    const rig = createVoxelBirdRig(speciesIdx, cols);
    rig.root.position.copy(origin);
    const normDir = dir.clone().normalize();
    rig.root.lookAt(origin.clone().add(normDir));
    this.scene.add(rig.root);

    const bird = {
      id: opts.id || `bbird_${owner.id}_${this._seq++}`,
      owner,
      theme,
      cols,
      isRemote: Boolean(opts.isRemote),
      rig,
      pos: origin.clone(),
      dir: normDir,
      speed: CONFIG.BEAST_BIRD_SPEED,
      age: 0,
      maxLife: CONFIG.BEAST_BIRD_MAX_LIFE,
      flapPhase: Math.random() * Math.PI * 2,
      featherTimer: 0.05,
      callbacks,
      destroyed: false,
    };

    this.birds.push(bird);
    if (vfx) {
      vfx.spawnSparks(origin, rig.species.featherHex, 7, 7.5, 0.11, 2);
      vfx.spawnSparks(origin, cols.mid, 4, 5.5, 0.07, 1);
    }
    return bird;
  }

  spawnSnakeWhip(owner, dir, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;
    for (let i = this.snakes.length - 1; i >= 0; i--) {
      if (this.snakes[i].owner === owner) {
        this._disposeSnake(this.snakes[i]);
        this.snakes.splice(i, 1);
      }
    }

    const theme = owner.theme || 'blue';
    const cols = getThemeColors(theme);
    const rig = createSnakeWhipRig(cols);
    this.scene.add(rig.root);

    const normDir = dir.clone().normalize();
    const segCount = rig.segments.length;
    const trailDirs = Array.from({ length: segCount + 1 }, () => normDir.clone());

    const snake = {
      id: opts.id || `bsnake_${owner.id}_${this._seq++}`,
      owner,
      theme,
      cols,
      isRemote: Boolean(opts.isRemote),
      rig,
      dir: normDir,
      prevLookDir: normDir.clone(),
      sweepEnergy: 0,
      sweepSpitTimer: 0,
      trailDirs,
      elapsed: 0,
      duration: CONFIG.BEAST_SNAKE_DURATION,
      reach: CONFIG.BEAST_SNAKE_REACH,
      hitFighterIds: new Set(),
      hitSummonIds: new Set(),
      wallBroken: false,
      biteFxDone: false,
      callbacks,
      destroyed: false,
    };

    this.snakes.push(snake);
    return snake;
  }

  spawnSummonSet(owner, kind, originBase, forwardDir, physics, vfx, sound, callbacks, opts = {}) {
    if (!owner) return [];
    const isBear = kind === 'bear';
    const isRemote = Boolean(opts.isRemote);

    for (let i = this.summons.length - 1; i >= 0; i--) {
      if (this.summons[i].owner === owner) {
        if (vfx) {
          vfx.spawnSparks(this.summons[i].pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xfef08a, 8, 7, 0.12, -2);
        }
        this._disposeSummon(this.summons[i]);
        this.summons.splice(i, 1);
      }
    }

    const theme = owner.theme || 'blue';
    const cols = getThemeColors(theme);
    const fwdH = new THREE.Vector3(forwardDir.x, 0, forwardDir.z);
    if (fwdH.lengthSq() < 1e-4) fwdH.set(0, 0, -1);
    else fwdH.normalize();
    const rightH = new THREE.Vector3(-fwdH.z, 0, fwdH.x).normalize();

    const count = isBear ? 1 : CONFIG.BEAST_WOLF_COUNT;
    const spawned = [];
    const providedIds = Array.isArray(opts.ids) ? opts.ids : null;

    for (let k = 0; k < count; k++) {
      const sideOff = count === 2 ? (k === 0 ? -1.45 : 1.45) : 0;
      const spawnPos = originBase
        .clone()
        .addScaledVector(fwdH, isBear ? 2.8 : 2.1)
        .addScaledVector(rightH, sideOff);
      spawnPos.y = Math.max(0.2, originBase.y + 0.35);

      if (physics) {
        const toSpawn = new THREE.Vector3().subVectors(spawnPos, originBase);
        const distS = toSpawn.length();
        if (distS > 0.2) {
          const hit = physics.raycast(originBase.clone().add(new THREE.Vector3(0, 0.9, 0)), toSpawn.clone().divideScalar(distS), distS);
          if (hit) {
            spawnPos.x = hit.point.x + hit.normal.x * (isBear ? 1.2 : 0.75);
            spawnPos.z = hit.point.z + hit.normal.z * (isBear ? 1.2 : 0.75);
          }
        }
      }

      const rig = isBear ? createVoxelBearRig(cols) : createVoxelWolfRig(cols);
      rig.root.position.copy(spawnPos);
      const yaw = Math.atan2(fwdH.x, fwdH.z);
      rig.root.rotation.y = yaw;
      this.scene.add(rig.root);

      const maxHp = isBear ? CONFIG.BEAST_BEAR_HP : CONFIG.BEAST_WOLF_HP;
      const sm = {
        id: (providedIds && providedIds[k]) || `bsum_${owner.id}_${kind}_${this._seq++}`,
        owner,
        kind,
        theme,
        cols,
        isRemote,
        rig,
        pos: spawnPos.clone(),
        vel: new THREE.Vector3(fwdH.x * 4.5, 3.5, fwdH.z * 4.5),
        yaw,
        radius: isBear ? 1.18 : 0.62,
        height: isBear ? 2.25 : 1.28,
        hp: maxHp,
        maxHp,
        speed: isBear ? CONFIG.BEAST_BEAR_SPEED : CONFIG.BEAST_WOLF_SPEED,
        damage: isBear ? CONFIG.BEAST_BEAR_DAMAGE : CONFIG.BEAST_WOLF_DAMAGE,
        attackCd: 0.45,
        maxAttackCd: isBear ? CONFIG.BEAST_BEAR_ATTACK_CD : CONFIG.BEAST_WOLF_ATTACK_CD,
        attackAnimTimer: 0,
        attackAnimDur: isBear ? 0.62 : 0.44,
        attackHitDone: false,
        attackVariant: 0,
        hurtFlashTimer: 0,
        jumpCd: 0,
        onGround: false,
        wasOnGround: false,
        stepDustTimer: 0.25,
        runPhase: k * Math.PI,
        life: isBear ? CONFIG.BEAST_BEAR_DURATION : CONFIG.BEAST_WOLF_DURATION,
        maxLife: isBear ? CONFIG.BEAST_BEAR_DURATION : CONFIG.BEAST_WOLF_DURATION,
        callbacks,
        destroyed: false,
      };

      this.summons.push(sm);
      spawned.push(sm);

      if (vfx) {
        if (isBear && vfx.spawnHeavyDust) vfx.spawnHeavyDust(spawnPos, 1.15);
        vfx.spawnShockRing(spawnPos, _vUp, cols.mid, 0.3, isBear ? 3.2 : 2.0, 0.34, 0.62);
        vfx.spawnSparks(spawnPos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xfef08a, isBear ? 16 : 9, 8.5, 0.12, 3);
      }
    }

    return spawned;
  }

  damageSummon(sm, amount, attacker, hitPoint, pushVec, vfx, sound, callbacks, opts = {}) {
    if (!sm || sm.destroyed || sm.hp <= 0) return false;
    if (attacker && isSameTeam(attacker, sm.owner)) return false;

    const dmg = Math.max(1, Math.round(amount));
    sm.hp = Math.max(0, sm.hp - dmg);
    sm.hurtFlashTimer = 0.16;
    if (pushVec) {
      sm.vel.addScaledVector(pushVec, sm.kind === 'bear' ? 0.45 : 0.85);
      sm.vel.y = Math.max(sm.vel.y, 3.2);
    }

    const pt = hitPoint || sm.pos.clone().add(new THREE.Vector3(0, sm.height * 0.5, 0));
    if (vfx) {
      vfx.spawnSparks(pt, sm.hp <= 0 ? 0xfef08a : sm.cols.spark, sm.hp <= 0 ? 18 : 9, 9.5, 0.12, 4);
      if (sm.hp <= 0) {
        vfx.spawnShockRing(pt, _vUp, sm.cols.mid, 0.25, sm.kind === 'bear' ? 3.4 : 2.1, 0.30, 0.68);
      }
    }
    if (sound && sound.playMagicHit) sound.playMagicHit(sm.hp <= 0);
    if (!opts.isRemote && callbacks && callbacks.onBeastSummonDamage && attacker && attacker.isLocalPlayer) {
      callbacks.onBeastSummonDamage(sm.id, dmg, pt);
    }

    if (sm.hp <= 0) {
      this._disposeSummon(sm);
      const idx = this.summons.indexOf(sm);
      if (idx !== -1) this.summons.splice(idx, 1);
      return true;
    }
    return false;
  }

  applyRemoteSummonDamage(summonId, dmg, pt, vfx, sound) {
    const sm = this.summons.find((s) => s.id === summonId && !s.destroyed);
    if (!sm) return;
    this.damageSummon(sm, dmg, null, pt, null, vfx, sound, null, { isRemote: true });
  }

  checkSegmentHitSummons(segA, segB, hitRadius, owner, damage, pushDir, vfx, sound, callbacks) {
    for (let i = this.summons.length - 1; i >= 0; i--) {
      const sm = this.summons[i];
      if (!sm || sm.destroyed || isSameTeam(owner, sm.owner)) continue;
      const center = sm.pos.clone().add(new THREE.Vector3(0, sm.height * 0.5, 0));
      const res = closestPointOnSegment(center, segA, segB);
      if (res.dist <= sm.radius + hitRadius) {
        const push = pushDir ? pushDir.clone().multiplyScalar(8.5) : null;
        this.damageSummon(sm, damage, owner, res.closest, push, vfx, sound, callbacks);
        return { summon: sm, hitPoint: res.closest };
      }
    }
    return null;
  }

  damageSummonsInRadius(center, radius, amount, attacker, vfx, sound, callbacks) {
    for (let i = this.summons.length - 1; i >= 0; i--) {
      const sm = this.summons[i];
      if (!sm || sm.destroyed || isSameTeam(attacker, sm.owner)) continue;
      const sCenter = sm.pos.clone().add(new THREE.Vector3(0, sm.height * 0.5, 0));
      const diff = new THREE.Vector3().subVectors(sCenter, center);
      const dist = diff.length();
      if (dist <= radius + sm.radius) {
        const push = dist > 0.05 ? diff.divideScalar(dist).multiplyScalar(11.0) : new THREE.Vector3(0, 5, 0);
        this.damageSummon(sm, amount, attacker, sCenter, push, vfx, sound, callbacks);
      }
    }
  }

  update(dt, physics, stage, fighters, earthConstructs, vfx, sound, cameraPos = null) {
    this._elapsed += dt;

    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      if (b.destroyed) {
        this.birds.splice(i, 1);
        continue;
      }
      b.age += dt;
      if (b.age >= b.maxLife) {
        this._disposeBird(b);
        this.birds.splice(i, 1);
        continue;
      }

      if (fighters && fighters.length > 0) {
        let bestTarget = null;
        let bestDist = 42.0;
        for (let fi = 0; fi < fighters.length; fi++) {
          const f = fighters[fi];
          if (!f || f.hp <= 0 || isSameTeam(b.owner, f) || f.isStealthed) continue;
          const tc = f.getCenterPosition();
          const toF = _vTmp1.subVectors(tc, b.pos);
          const d = toF.length();
          if (d < bestDist && d > 0.4) {
            const dot = toF.dot(b.dir) / d;
            if (dot > 0.35) {
              bestDist = d;
              bestTarget = tc;
            }
          }
        }
        if (bestTarget) {
          const desired = _vTmp2.subVectors(bestTarget, b.pos).normalize();
          b.dir.lerp(desired, Math.min(1, CONFIG.BEAST_BIRD_TURN_RATE * dt)).normalize();
        }
      }

      const prevPos = b.pos.clone();
      const stepDist = b.speed * dt;
      const nextPos = prevPos.clone().addScaledVector(b.dir, stepDist);

      b.flapPhase += dt * b.rig.species.flapSpeed;
      const flap = Math.sin(b.flapPhase);
      const outerLag = Math.sin(b.flapPhase - 0.72);
      b.rig.leftWing.innerPivot.rotation.z = flap * 0.74 + 0.06;
      b.rig.leftWing.outerPivot.rotation.z = outerLag * 0.60;
      b.rig.rightWing.innerPivot.rotation.z = -flap * 0.74 - 0.06;
      b.rig.rightWing.outerPivot.rotation.z = -outerLag * 0.60;
      if (b.rig.wisps) b.rig.wisps.update(this._elapsed);

      const liftVisualY = -flap * 0.09;
      b.rig.root.position.set(nextPos.x, nextPos.y + liftVisualY, nextPos.z);
      b.rig.root.lookAt(nextPos.x + b.dir.x, nextPos.y + b.dir.y + liftVisualY, nextPos.z + b.dir.z);

      b.featherTimer -= dt;
      if (b.featherTimer <= 0 && vfx) {
        b.featherTimer = 0.085;
        vfx.spawnSparks(b.pos, b.rig.species.featherHex, 1, 2.4, 0.10, -1.8);
      }

      let consumed = false;
      if (fighters && fighters.length > 0) {
        for (let fi = 0; fi < fighters.length; fi++) {
          const f = fighters[fi];
          if (!f || f.hp <= 0 || isSameTeam(b.owner, f)) continue;
          const fc = f.getCenterPosition();
          const hitRad = CONFIG.BEAST_BIRD_HIT_RADIUS + (f.isBeastMode ? CONFIG.BEAST_ULT_HITBOX_BONUS : 0);
          const seg = closestPointOnSegment(fc, prevPos, nextPos);
          if (seg.dist <= hitRad) {
            const push = b.dir.clone().multiplyScalar(CONFIG.BEAST_BIRD_KNOCKBACK);
            push.y = Math.max(push.y, 2.4);
            f.receiveMagicDamage(b.owner, CONFIG.BEAST_BIRD_DAMAGE, push, seg.closest, vfx, sound, b.callbacks, false, {
              skipOnlineHitEmit: b.isRemote,
            });
            if (vfx) {
              vfx.spawnShockRing(seg.closest, b.dir.clone().negate(), b.cols.mid, 0.16, 1.7, 0.20, 0.56);
              vfx.spawnSparks(seg.closest, b.rig.species.featherHex, 10, 9.5, 0.13, 3);
            }
            consumed = true;
            break;
          }
        }
      }

      if (!consumed && !b.isRemote) {
        const sHit = this.checkSegmentHitSummons(prevPos, nextPos, CONFIG.BEAST_BIRD_HIT_RADIUS * 0.85, b.owner, CONFIG.BEAST_BIRD_DAMAGE, b.dir, vfx, sound, b.callbacks);
        if (sHit) consumed = true;
      }

      if (!consumed && physics && stepDist > 1e-4) {
        const wallHit = physics.raycast(prevPos, b.dir, stepDist + 0.25);
        if (wallHit) {
          const block = wallHit.collider.blockRef;
          if (!b.isRemote) {
            if (block && block.isEarthWall && !block.destroyed && earthConstructs) {
              earthConstructs.damageEarthWall(block, false, wallHit.point, b.dir, physics, vfx, sound, { isRemote: false, callbacks: b.callbacks });
            } else if (block && !block.destroyed && stage) {
              stage.damageBlock(block, CONFIG.BEAST_BIRD_WALL_DAMAGE, wallHit.point, b.dir, vfx, sound, physics, b.owner, {
                isBeam: false,
                radius: 1.0,
                seed: ((Math.floor(this._elapsed * 1000) + i * 23) >>> 0),
                isRemote: false,
                callbacks: b.callbacks,
              });
            }
          }
          if (vfx) {
            vfx.spawnSparks(wallHit.point, b.rig.species.featherHex, 9, 8.5, 0.12, 3);
          }
          consumed = true;
        }
      }

      if (consumed) {
        this._disposeBird(b);
        this.birds.splice(i, 1);
      } else {
        b.pos.copy(nextPos);
      }
    }

    for (let i = this.snakes.length - 1; i >= 0; i--) {
      const s = this.snakes[i];
      if (s.destroyed || !s.owner || s.owner.hp <= 0) {
        this._disposeSnake(s);
        this.snakes.splice(i, 1);
        continue;
      }
      s.elapsed += dt;
      const p = THREE.MathUtils.clamp(s.elapsed / Math.max(0.01, s.duration), 0, 1);

      const liveLook = s.owner.getLookDirection ? s.owner.getLookDirection().normalize() : s.dir.clone();
      const angDelta = s.prevLookDir.angleTo(liveLook);
      const rawSweepSpeed = dt > 0.0005 ? (angDelta / dt) : 0;
      s.sweepEnergy = THREE.MathUtils.lerp(s.sweepEnergy, Math.min(2.6, rawSweepSpeed * 0.42), Math.min(1, 14 * dt));
      s.prevLookDir.copy(liveLook);
      s.dir.copy(liveLook);

      const segs = s.rig.segments;
      const segCount = segs.length;

      for (let k = 0; k <= segCount; k++) {
        const frac = k / segCount;
        const followRate = THREE.MathUtils.lerp(28.0, 7.2, Math.pow(frac, 1.15));
        s.trailDirs[k].lerp(liveLook, Math.min(1, followRate * dt)).normalize();
      }

      const liveRight = new THREE.Vector3().crossVectors(liveLook, _vUp);
      if (liveRight.lengthSq() < 1e-4) liveRight.set(1, 0, 0);
      else liveRight.normalize();
      const liveUp = new THREE.Vector3().crossVectors(liveRight, liveLook).normalize();

      let extFrac;
      let baseWaveAmp;
      let jawOpen;
      if (p < 0.25) {
        const w = p / 0.25;
        extFrac = 0.14 + w * 0.20;
        baseWaveAmp = 0.50 + w * 0.52;
        jawOpen = 0.18 + w * 0.48;
      } else if (p < 0.58) {
        const e = (p - 0.25) / 0.33;
        const ease = 1 - Math.pow(1 - e, 3);
        extFrac = THREE.MathUtils.lerp(0.34, 1.0, ease);
        baseWaveAmp = THREE.MathUtils.lerp(1.08, 0.34, ease);
        jawOpen = e < 0.72 ? (0.66 + (e / 0.72) * 0.52) : THREE.MathUtils.lerp(1.18, 0.10, (e - 0.72) / 0.28);
      } else {
        const r = (p - 0.58) / 0.42;
        extFrac = THREE.MathUtils.lerp(1.0, 0.08, r * r);
        baseWaveAmp = 0.44 * (1 - r) + 0.16;
        jawOpen = 0.12;
      }

      const waveAmp = baseWaveAmp + s.sweepEnergy * 0.36;

      const rootOrigin = s.owner.getEyePosition()
        .addScaledVector(liveRight, 0.34)
        .addScaledVector(liveUp, -0.22)
        .addScaledVector(liveLook, 0.36);

      const curReach = s.reach * extFrac;
      const stepLen = curReach / segCount;
      const phaseBase = s.elapsed * (23.0 + s.sweepEnergy * 4.5);

      let prevPt = rootOrigin.clone();
      let cursor = rootOrigin.clone();
      const segPoints = [];

      for (let k = 0; k < segCount; k++) {
        const frac = (k + 0.5) / segCount;
        const segDir = s.trailDirs[k];
        const segRight = new THREE.Vector3().crossVectors(segDir, _vUp);
        if (segRight.lengthSq() < 1e-4) segRight.set(1, 0, 0);
        else segRight.normalize();
        const segUp = new THREE.Vector3().crossVectors(segRight, segDir).normalize();

        cursor.addScaledVector(segDir, stepLen);
        const env = Math.sin(frac * Math.PI);
        const sideWave = Math.sin(frac * 7.8 - phaseBase) * waveAmp * env;
        const upWave = Math.cos(frac * 5.8 - phaseBase * 0.85) * waveAmp * 0.42 * env;

        const pt = cursor.clone()
          .addScaledVector(segRight, sideWave)
          .addScaledVector(segUp, upWave);
        segPoints.push(pt);
        segs[k].position.copy(pt);
        const segScaleZ = Math.max(0.24, stepLen * 1.24);
        segs[k].scale.set(1, 1, segScaleZ);
        if (k > 0) {
          segs[k].lookAt(pt.clone().add(_vTmp1.subVectors(pt, prevPt)));
        } else {
          segs[k].lookAt(pt.clone().add(segDir));
        }
        prevPt = pt;
      }

      const tipDir = s.trailDirs[segCount];
      const headPos = prevPt.clone().addScaledVector(tipDir, 0.34);
      s.rig.headGroup.position.copy(headPos);
      const headForward = _vTmp1.subVectors(headPos, prevPt);
      if (headForward.lengthSq() < 1e-5) headForward.copy(tipDir);
      else headForward.normalize();
      s.rig.headGroup.lookAt(headPos.clone().add(headForward));
      s.rig.lowerJawPivot.rotation.x = jawOpen;
      s.rig.upperJaw.rotation.x = -jawOpen * 0.38;

      if (s.sweepEnergy > 0.32 && p >= 0.22 && p <= 0.72 && vfx) {
        s.sweepSpitTimer -= dt;
        if (s.sweepSpitTimer <= 0) {
          s.sweepSpitTimer = 0.045;
          vfx.spawnSparks(headPos, Math.random() < 0.65 ? 0x4ade80 : 0x22c55e, 3, 7.5 + s.sweepEnergy * 3.0, 0.11, 2.5);
        }
      }

      if (!s.biteFxDone && p >= 0.46) {
        s.biteFxDone = true;
        if (vfx) {
          vfx.spawnShockRing(headPos, headForward, 0x4ade80, 0.22, 2.3 + s.sweepEnergy * 0.4, 0.26, 0.72);
          vfx.spawnSparks(headPos, 0x4ade80, 14 + Math.round(s.sweepEnergy * 5), 11, 0.12, 3);
        }
        if (sound && sound.playSnakeBite) sound.playSnakeBite();
      }

      if (p >= 0.26 && p <= 0.66) {
        const startIdx = Math.floor(segCount * 0.42);
        const activePts = segPoints.slice(startIdx);
        activePts.push(headPos);

        if (fighters && fighters.length > 0) {
          for (let fi = 0; fi < fighters.length; fi++) {
            const f = fighters[fi];
            if (!f || f.hp <= 0 || isSameTeam(s.owner, f) || s.hitFighterIds.has(f.id)) continue;
            const fc = f.getCenterPosition();
            const effR = CONFIG.BEAST_SNAKE_HIT_RADIUS + (f.isBeastMode ? CONFIG.BEAST_ULT_HITBOX_BONUS : 0);
            let bestHit = null;
            for (let ap = 0; ap < activePts.length - 1; ap++) {
              const res = closestPointOnSegment(fc, activePts[ap], activePts[ap + 1]);
              if (res.dist <= effR) {
                bestHit = res.closest;
                break;
              }
            }
            if (bestHit) {
              s.hitFighterIds.add(f.id);
              const push = tipDir.clone().multiplyScalar(CONFIG.BEAST_SNAKE_KNOCKBACK);
              push.y = Math.max(push.y, 3.8);
              f.receiveMagicDamage(s.owner, CONFIG.BEAST_SNAKE_DAMAGE, push, bestHit, vfx, sound, s.callbacks, true, {
                skipOnlineHitEmit: s.isRemote,
                applyVenom: true,
              });
              if (vfx) {
                vfx.spawnShockRing(bestHit, tipDir.clone().negate(), 0x4ade80, 0.25, 2.6, 0.28, 0.85);
                vfx.spawnSparks(bestHit, 0x22c55e, 18, 13, 0.14, 4);
              }
            }
          }
        }

        if (!s.isRemote) {
          for (let si = this.summons.length - 1; si >= 0; si--) {
            const sm = this.summons[si];
            if (!sm || sm.destroyed || isSameTeam(s.owner, sm.owner) || s.hitSummonIds.has(sm.id)) continue;
            const sc = sm.pos.clone().add(new THREE.Vector3(0, sm.height * 0.5, 0));
            let hitPt = null;
            for (let ap = 0; ap < activePts.length - 1; ap++) {
              const res = closestPointOnSegment(sc, activePts[ap], activePts[ap + 1]);
              if (res.dist <= sm.radius + CONFIG.BEAST_SNAKE_HIT_RADIUS) {
                hitPt = res.closest;
                break;
              }
            }
            if (hitPt) {
              s.hitSummonIds.add(sm.id);
              this.damageSummon(sm, CONFIG.BEAST_SNAKE_DAMAGE + 6, s.owner, hitPt, tipDir.clone().multiplyScalar(9.0), vfx, sound, s.callbacks);
            }
          }

          if (!s.wallBroken && physics) {
            const wh = physics.raycast(rootOrigin, tipDir, curReach + 0.5);
            if (wh && wh.collider.blockRef) {
              s.wallBroken = true;
              const blk = wh.collider.blockRef;
              if (blk.isEarthWall && !blk.destroyed && earthConstructs) {
                earthConstructs.damageEarthWall(blk, false, wh.point, tipDir, physics, vfx, sound, { isRemote: false, callbacks: s.callbacks });
              } else if (!blk.destroyed && stage) {
                stage.damageBlock(blk, CONFIG.BEAST_SNAKE_WALL_DAMAGE, wh.point, tipDir, vfx, sound, physics, s.owner, {
                  isBeam: false,
                  radius: 1.5,
                  seed: ((Math.floor(this._elapsed * 1000) + i * 47) >>> 0),
                  isRemote: false,
                  callbacks: s.callbacks,
                });
              }
            }
          }
        }
      }

      if (s.elapsed >= s.duration) {
        this._disposeSnake(s);
        this.snakes.splice(i, 1);
      }
    }

    for (let i = this.summons.length - 1; i >= 0; i--) {
      const sm = this.summons[i];
      if (sm.destroyed || !sm.owner || sm.owner.hp <= 0) {
        this._disposeSummon(sm);
        this.summons.splice(i, 1);
        continue;
      }

      sm.life -= dt;
      if (sm.life <= 0 || sm.pos.y < -28.0) {
        if (vfx) {
          vfx.spawnSparks(sm.pos.clone().add(new THREE.Vector3(0, sm.height * 0.5, 0)), sm.cols.spark, 12, 8, 0.12, -2);
        }
        this._disposeSummon(sm);
        this.summons.splice(i, 1);
        continue;
      }

      if (sm.attackCd > 0) sm.attackCd = Math.max(0, sm.attackCd - dt);
      if (sm.jumpCd > 0) sm.jumpCd = Math.max(0, sm.jumpCd - dt);
      if (sm.hurtFlashTimer > 0) sm.hurtFlashTimer = Math.max(0, sm.hurtFlashTimer - dt);

      let targetObj = null;
      let targetPos = null;
      let bestDist = 75.0;

      if (fighters && fighters.length > 0) {
        for (let fi = 0; fi < fighters.length; fi++) {
          const f = fighters[fi];
          if (!f || f.hp <= 0 || isSameTeam(sm.owner, f) || f.isStealthed) continue;
          const d = f.position.distanceTo(sm.pos);
          if (d < bestDist) {
            bestDist = d;
            targetObj = f;
            targetPos = f.getCenterPosition();
          }
        }
      }
      if (!targetObj) {
        for (let si = 0; si < this.summons.length; si++) {
          const other = this.summons[si];
          if (!other || other.destroyed || isSameTeam(sm.owner, other.owner)) continue;
          const d = other.pos.distanceTo(sm.pos);
          if (d < bestDist) {
            bestDist = d;
            targetObj = other;
            targetPos = other.pos.clone().add(new THREE.Vector3(0, other.height * 0.5, 0));
          }
        }
      }

      const isBear = sm.kind === 'bear';
      const attackRange = isBear ? 3.5 : 4.2;
      let moving = false;

      if (targetObj && targetPos) {
        const dx = targetPos.x - sm.pos.x;
        const dz = targetPos.z - sm.pos.z;
        const dy = targetPos.y - (sm.pos.y + sm.height * 0.5);
        const hDist = Math.hypot(dx, dz);

        if (hDist > 0.15) {
          const desiredYaw = Math.atan2(dx, dz);
          let diffY = ((desiredYaw - sm.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (diffY < -Math.PI) diffY += Math.PI * 2;
          sm.yaw += diffY * Math.min(1, (isBear ? 6.5 : 11.0) * dt);
        }

        const dirX = hDist > 0.05 ? dx / hDist : Math.sin(sm.yaw);
        const dirZ = hDist > 0.05 ? dz / hDist : Math.cos(sm.yaw);

        if (sm.attackAnimTimer <= 0 && hDist <= attackRange && Math.abs(dy) <= (isBear ? 3.0 : 3.2) && sm.attackCd <= 0) {
          sm.attackAnimTimer = sm.attackAnimDur;
          sm.attackHitDone = false;
          sm.attackCd = sm.maxAttackCd;
          sm.attackVariant = (sm.attackVariant + 1) % 2;
          if (!isBear) {
            sm.vel.x = dirX * (sm.speed * 1.38);
            sm.vel.z = dirZ * (sm.speed * 1.38);
            sm.vel.y = Math.max(sm.vel.y, 7.6 + Math.max(0, dy) * 0.6);
            sm.onGround = false;
            if (sound && sound.playWolfBark) sound.playWolfBark();
          } else {
            sm.vel.x = dirX * (sm.speed * 0.45);
            sm.vel.z = dirZ * (sm.speed * 0.45);
            if (sound && sound.playBearRoar) sound.playBearRoar(true);
          }
        } else if (sm.attackAnimTimer <= 0) {
          moving = hDist > (isBear ? 2.0 : 1.5);
          if (moving) {
            sm.vel.x = THREE.MathUtils.lerp(sm.vel.x, dirX * sm.speed, Math.min(1, 8.5 * dt));
            sm.vel.z = THREE.MathUtils.lerp(sm.vel.z, dirZ * sm.speed, Math.min(1, 8.5 * dt));
          } else {
            sm.vel.x *= Math.max(0, 1 - 8 * dt);
            sm.vel.z *= Math.max(0, 1 - 8 * dt);
          }

          if (sm.onGround && sm.jumpCd <= 0 && physics) {
            const probeOrigin = sm.pos.clone().add(new THREE.Vector3(0, 0.55, 0));
            const fwdHit = physics.raycast(probeOrigin, new THREE.Vector3(dirX, 0, dirZ), sm.radius + 1.35);
            const needsHighJump = dy > 1.6 && hDist < 16.0;
            if (fwdHit || needsHighJump) {
              sm.vel.y = isBear ? 13.5 : 15.2;
              sm.onGround = false;
              sm.jumpCd = isBear ? 1.1 : 0.75;
            }
          }
        }
      } else {
        const toOwnX = sm.owner.position.x - sm.pos.x;
        const toOwnZ = sm.owner.position.z - sm.pos.z;
        const oDist = Math.hypot(toOwnX, toOwnZ);
        if (oDist > 5.5) {
          moving = true;
          sm.yaw = Math.atan2(toOwnX, toOwnZ);
          sm.vel.x = THREE.MathUtils.lerp(sm.vel.x, (toOwnX / oDist) * sm.speed * 0.75, 5 * dt);
          sm.vel.z = THREE.MathUtils.lerp(sm.vel.z, (toOwnZ / oDist) * sm.speed * 0.75, 5 * dt);
        } else {
          sm.vel.x *= Math.max(0, 1 - 6 * dt);
          sm.vel.z *= Math.max(0, 1 - 6 * dt);
        }
      }

      sm.wasOnGround = sm.onGround;
      const preVelY = sm.vel.y;
      sm.vel.y -= 28.0 * dt;
      if (physics && physics.moveAndSlide) {
        const col = physics.moveAndSlide(sm.pos, sm.vel, sm.radius, sm.height, dt);
        sm.onGround = Boolean(col && col.onGround);
      } else {
        sm.pos.addScaledVector(sm.vel, dt);
        if (sm.pos.y < 0) { sm.pos.y = 0; sm.vel.y = 0; sm.onGround = true; }
      }

      if (isBear && vfx && vfx.spawnHeavyDust) {
        if (!sm.wasOnGround && sm.onGround && preVelY < -4.0) {
          vfx.spawnHeavyDust(sm.pos, 1.15);
        } else if (sm.onGround && moving) {
          sm.stepDustTimer -= dt;
          if (sm.stepDustTimer <= 0) {
            sm.stepDustTimer = 0.42;
            vfx.spawnHeavyDust(sm.pos, 0.75);
          }
        }
      }

      if (sm.attackAnimTimer > 0) {
        sm.attackAnimTimer = Math.max(0, sm.attackAnimTimer - dt);
        const atkProg = 1 - sm.attackAnimTimer / Math.max(0.01, sm.attackAnimDur);
        const hitTiming = isBear ? 0.50 : 0.42;
        if (!sm.attackHitDone && atkProg >= hitTiming) {
          sm.attackHitDone = true;
          const fwdVec = new THREE.Vector3(Math.sin(sm.yaw), 0, Math.cos(sm.yaw));
          const strikeCenter = sm.pos.clone().addScaledVector(fwdVec, isBear ? 1.95 : 1.15).add(new THREE.Vector3(0, isBear ? 1.2 : 0.8, 0));

          if (isBear && vfx) {
            if (vfx.spawnClawSlash) vfx.spawnClawSlash(strikeCenter, fwdVec, sm.cols.mid, sm.attackVariant === 0);
            if (vfx.spawnHeavyDust) vfx.spawnHeavyDust(sm.pos.clone().addScaledVector(fwdVec, 1.5), 1.05);
            vfx.spawnSparks(strikeCenter, 0xfef08a, 14, 12, 0.14, 4);
          } else if (vfx) {
            vfx.spawnSparks(strikeCenter, 0xfef08a, 8, 9, 0.10, 3);
          }

          if (!sm.isRemote) {
            const hitRad = isBear ? 3.05 : 1.85;
            if (fighters && fighters.length > 0) {
              for (let fi = 0; fi < fighters.length; fi++) {
                const f = fighters[fi];
                if (!f || f.hp <= 0 || isSameTeam(sm.owner, f)) continue;
                const fc = f.getCenterPosition();
                if (fc.distanceTo(strikeCenter) <= hitRad + (f.isBeastMode ? CONFIG.BEAST_ULT_HITBOX_BONUS : 0)) {
                  const push = fwdVec.clone().multiplyScalar(isBear ? 13.5 : 5.8);
                  push.y = isBear ? 6.5 : 3.2;
                  f.receiveMagicDamage(sm.owner, sm.damage, push, fc, vfx, sound, sm.callbacks, isBear, {
                    skipOnlineHitEmit: sm.isRemote,
                  });
                }
              }
            }
            this.damageSummonsInRadius(strikeCenter, hitRad * 0.85, sm.damage, sm.owner, vfx, sound, sm.callbacks);
          }
        }
      }

      sm.rig.root.position.copy(sm.pos);
      sm.rig.root.rotation.y = sm.yaw;
      if (sm.rig.wisps) sm.rig.wisps.update(this._elapsed);

      const spdH = Math.hypot(sm.vel.x, sm.vel.z);
      sm.runPhase += dt * (moving ? (isBear ? 7.6 : 16.5) : 3.2);

      if (sm.life < 1.5) {
        sm.rig.root.visible = Math.floor(sm.life * 14) % 2 === 0;
      } else {
        sm.rig.root.visible = true;
      }

      if (sm.hurtFlashTimer > 0) {
        sm.rig.furMat.emissive.setHex(0xef4444);
        sm.rig.furMat.emissiveIntensity = 0.72;
      } else {
        sm.rig.furMat.emissive.setHex(0x000000);
        sm.rig.furMat.emissiveIntensity = 0;
      }

      const atkProg = sm.attackAnimTimer > 0 ? (1 - sm.attackAnimTimer / Math.max(0.01, sm.attackAnimDur)) : 0;
      if (!isBear) {
        const gal = Math.sin(sm.runPhase);
        const galOpp = Math.sin(sm.runPhase + 0.95);
        if (sm.attackAnimTimer > 0) {
          const lunge = Math.sin(atkProg * Math.PI);
          sm.rig.bodyPivot.position.y = 0.82 + lunge * 0.24;
          sm.rig.bodyPivot.rotation.x = -0.30 * lunge;
          sm.rig.legs.fl.hip.rotation.x = -1.08 * lunge;
          sm.rig.legs.fl.knee.rotation.x = 0.45 * lunge;
          sm.rig.legs.fr.hip.rotation.x = -1.08 * lunge;
          sm.rig.legs.fr.knee.rotation.x = 0.45 * lunge;
          sm.rig.legs.bl.hip.rotation.x = 0.90 * lunge;
          sm.rig.legs.bl.knee.rotation.x = -0.35 * lunge;
          sm.rig.legs.br.hip.rotation.x = 0.90 * lunge;
          sm.rig.legs.br.knee.rotation.x = -0.35 * lunge;
          sm.rig.jawPivot.rotation.x = atkProg < 0.48 ? 0.72 : 0.08;
        } else {
          const amp = spdH > 1.2 ? 0.78 : 0.05;
          sm.rig.bodyPivot.position.y = 0.78 + Math.abs(gal) * (spdH > 1.2 ? 0.14 : 0.02);
          sm.rig.bodyPivot.rotation.x = gal * (spdH > 1.2 ? 0.16 : 0.02);
          sm.rig.legs.fl.hip.rotation.x = gal * amp;
          sm.rig.legs.fl.knee.rotation.x = Math.max(0, -gal) * amp * 0.85;
          sm.rig.legs.fr.hip.rotation.x = Math.sin(sm.runPhase + 0.38) * amp;
          sm.rig.legs.fr.knee.rotation.x = Math.max(0, -Math.sin(sm.runPhase + 0.38)) * amp * 0.85;
          sm.rig.legs.bl.hip.rotation.x = -galOpp * amp;
          sm.rig.legs.bl.knee.rotation.x = Math.max(0, galOpp) * amp * 0.65;
          sm.rig.legs.br.hip.rotation.x = -Math.sin(sm.runPhase + 1.32) * amp;
          sm.rig.legs.br.knee.rotation.x = Math.max(0, Math.sin(sm.runPhase + 1.32)) * amp * 0.65;
          sm.rig.jawPivot.rotation.x = 0.10 + Math.sin(this._elapsed * 6) * 0.05;
        }
        sm.rig.tailPivot.rotation.y = Math.sin(this._elapsed * 10 + i) * 0.38;
        sm.rig.tailPivot.rotation.x = 0.18;
      } else {
        const walk = Math.sin(sm.runPhase);
        if (sm.attackAnimTimer > 0) {
          let rear = 0;
          let armSwing = 0;
          if (atkProg < 0.38) {
            rear = atkProg / 0.38;
            armSwing = -1.48 * rear;
          } else if (atkProg < 0.62) {
            const slamT = (atkProg - 0.38) / 0.24;
            rear = THREE.MathUtils.lerp(1.0, 0.20, slamT * slamT);
            armSwing = THREE.MathUtils.lerp(-1.48, 0.98, slamT);
          } else {
            const recT = (atkProg - 0.62) / 0.38;
            rear = THREE.MathUtils.lerp(0.20, 0, recT);
            armSwing = THREE.MathUtils.lerp(0.98, 0, recT);
          }
          sm.rig.bodyPivot.position.y = 1.12 + rear * 0.56;
          sm.rig.bodyPivot.rotation.x = -rear * 0.70;
          if (sm.attackVariant === 0) {
            sm.rig.legs.fl.hip.rotation.x = armSwing;
            sm.rig.legs.fr.hip.rotation.x = armSwing;
            sm.rig.legs.fl.knee.rotation.x = -0.35 * rear;
            sm.rig.legs.fr.knee.rotation.x = -0.35 * rear;
            sm.rig.legs.fl.hip.rotation.z = -0.20 * rear;
            sm.rig.legs.fr.hip.rotation.z = 0.20 * rear;
          } else {
            sm.rig.legs.fr.hip.rotation.x = armSwing * 1.15;
            sm.rig.legs.fr.hip.rotation.z = THREE.MathUtils.lerp(0.68, -0.58, atkProg);
            sm.rig.legs.fr.knee.rotation.x = -0.28;
            sm.rig.legs.fl.hip.rotation.x = -0.42 * rear;
            sm.rig.legs.fl.knee.rotation.x = 0.25 * rear;
          }
          sm.rig.legs.bl.hip.rotation.x = rear * 0.55;
          sm.rig.legs.br.hip.rotation.x = rear * 0.55;
          sm.rig.legs.bl.knee.rotation.x = 0.18 * rear;
          sm.rig.legs.br.knee.rotation.x = 0.18 * rear;
          sm.rig.jawPivot.rotation.x = 0.62 * rear + 0.12;
        } else {
          const amp = spdH > 0.8 ? 0.48 : 0.04;
          sm.rig.bodyPivot.position.y = 1.12 + Math.abs(walk) * (spdH > 0.8 ? 0.09 : 0.02);
          sm.rig.bodyPivot.rotation.x = 0;
          sm.rig.bodyPivot.rotation.z = walk * (spdH > 0.8 ? 0.08 : 0.01);
          sm.rig.legs.fl.hip.rotation.x = walk * amp;
          sm.rig.legs.fl.knee.rotation.x = Math.max(0, -walk) * amp * 0.5;
          sm.rig.legs.br.hip.rotation.x = walk * amp;
          sm.rig.legs.br.knee.rotation.x = Math.max(0, -walk) * amp * 0.4;
          sm.rig.legs.fr.hip.rotation.x = -walk * amp;
          sm.rig.legs.fr.knee.rotation.x = Math.max(0, walk) * amp * 0.5;
          sm.rig.legs.bl.hip.rotation.x = -walk * amp;
          sm.rig.legs.bl.knee.rotation.x = Math.max(0, walk) * amp * 0.4;
          sm.rig.legs.fl.hip.rotation.z = 0;
          sm.rig.legs.fr.hip.rotation.z = 0;
          sm.rig.jawPivot.rotation.x = 0.08;
        }
      }

      const hpRatio = THREE.MathUtils.clamp(sm.hp / Math.max(1, sm.maxHp), 0, 1);
      sm.rig.hpBar.fillMesh.scale.x = Math.max(0.001, hpRatio);
      if (cameraPos) {
        sm.rig.hpBar.group.lookAt(cameraPos);
      }
    }
  }
}
