import * as THREE from 'three';

/**
 * 決定論的ハッシュ＆2D/3Dフラクタルノイズ（自然な断崖・岩棚・風化欠けの彫刻用）
 */
export function hash3(x, y, z) {
  let n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function valueNoise2(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash3(ix, 0, iz);
  const b = hash3(ix + 1, 0, iz);
  const c = hash3(ix, 0, iz + 1);
  const d = hash3(ix + 1, 0, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2(x, z, octaves = 3) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += valueNoise2(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return val / norm;
}

export function valueNoise3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

/**
 * 16進カラーを擬似AO・明度係数で調整した THREE.Color を返す
 */
export function shadeHex(hex, brightness = 1.0, satShift = 0.0) {
  const c = new THREE.Color(hex);
  if (satShift !== 0) {
    c.offsetHSL(0, satShift, 0);
  }
  c.multiplyScalar(brightness);
  return c;
}

/**
 * 微細な石目法線マップ（InstancedMesh の1ボクセル表面がプラスチックに見えないようにする）
 */
let _cachedMicroNormal = null;
export function getMicroStoneNormalMap() {
  if (_cachedMicroNormal) return _cachedMicroNormal;
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1 ? 0.25 : 0.65;
      h[y * size + x] = border + (hash3(x * 3.1, y * 5.7, 1.3) - 0.5) * 0.35;
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x + size - 1) % size)];
      const r = h[y * size + ((x + 1) % size)];
      const u = h[((y + size - 1) % size) * size + x];
      const dn = h[((y + 1) % size) * size + x];
      const nx = -(r - l) * 1.9;
      const ny = -(dn - u) * 1.9;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  _cachedMicroNormal = tex;
  return tex;
}

/**
 * 大量のマイクロボクセルを1つの InstancedMesh へまとめる高速バッチャー
 * 1万個超のボクセルを1〜2ドローコールで60fps描画する
 */
export class VoxelBatch {
  constructor() {
    /** @type {Array<{x:number,y:number,z:number,sx:number,sy:number,sz:number,r:number,g:number,b:number}>} */
    this.items = [];
    this._tmpColor = new THREE.Color();
  }

  add(x, y, z, sx, sy, sz, colorHex, brightness = 1.0) {
    this._tmpColor.setHex(colorHex);
    this._tmpColor.multiplyScalar(brightness);
    this.items.push({
      x,
      y,
      z,
      sx,
      sy,
      sz,
      rx: 0,
      ry: 0,
      rz: 0,
      r: this._tmpColor.r,
      g: this._tmpColor.g,
      b: this._tmpColor.b,
    });
  }

  addOriented(x, y, z, sx, sy, sz, colorHex, brightness = 1.0, rx = 0, ry = 0, rz = 0) {
    this._tmpColor.setHex(colorHex);
    this._tmpColor.multiplyScalar(brightness);
    this.items.push({
      x,
      y,
      z,
      sx,
      sy,
      sz,
      rx,
      ry,
      rz,
      r: this._tmpColor.r,
      g: this._tmpColor.g,
      b: this._tmpColor.b,
    });
  }

  addColor(x, y, z, sx, sy, sz, colorObj) {
    this.items.push({
      x,
      y,
      z,
      sx,
      sy,
      sz,
      r: colorObj.r,
      g: colorObj.g,
      b: colorObj.b,
    });
  }

  buildMesh(options = {}) {
    const {
      castShadow = true,
      receiveShadow = true,
      roughness = 0.84,
      metalness = 0.06,
      useNormalMap = true,
      transparent = false,
      opacity = 1.0,
      depthWrite = true,
    } = options;

    const count = this.items.length;
    if (count === 0) return null;

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const matParams = {
      color: 0xffffff,
      roughness,
      metalness,
      transparent,
      opacity,
      depthWrite,
    };
    if (useNormalMap && !transparent) {
      matParams.normalMap = getMicroStoneNormalMap();
      matParams.normalScale = new THREE.Vector2(0.85, 0.85);
    }

    const mat = new THREE.MeshStandardMaterial(matParams);
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const it = this.items[i];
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
}

/**
 * 複数のローカルボクセルボックス { x, y, z, w, h, d, color, ao } を
 * 頂点カラー付き単一 BufferGeometry へ高速結合する（破壊可能オブジェクトの脱・豆腐化用）
 */
const UNIT_BOX_FACES = [
  // +X
  { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]], shade: 0.96 },
  // -X
  { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]], shade: 0.84 },
  // +Y
  { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]], shade: 1.08 },
  // -Y
  { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]], shade: 0.66 },
  // +Z
  { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]], shade: 0.92 },
  // -Z
  { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]], shade: 0.88 },
];

export function mergeVoxelBoxesToGeometry(boxes, offsetX = 0, offsetY = 0, offsetZ = 0) {
  const numBoxes = boxes.length;
  if (numBoxes === 0) return null;
  const positions = new Float32Array(numBoxes * 24 * 3);
  const normals = new Float32Array(numBoxes * 24 * 3);
  const colors = new Float32Array(numBoxes * 24 * 3);
  const indices = new Uint32Array(numBoxes * 36);

  const tmpCol = new THREE.Color();
  let vCursor = 0;
  let iCursor = 0;

  for (let b = 0; b < numBoxes; b++) {
    const box = boxes[b];
    const ao = box.ao !== undefined ? box.ao : 1.0;
    tmpCol.setHex(box.color);

    for (let f = 0; f < 6; f++) {
      const face = UNIT_BOX_FACES[f];
      const baseVertex = vCursor;
      const mul = ao * face.shade;
      const cr = Math.min(1, tmpCol.r * mul);
      const cg = Math.min(1, tmpCol.g * mul);
      const cb = Math.min(1, tmpCol.b * mul);

      for (let k = 0; k < 4; k++) {
        const pt = face.v[k];
        const pIdx = vCursor * 3;
        positions[pIdx] = box.x - offsetX + pt[0] * box.w;
        positions[pIdx + 1] = box.y - offsetY + pt[1] * box.h;
        positions[pIdx + 2] = box.z - offsetZ + pt[2] * box.d;

        normals[pIdx] = face.n[0];
        normals[pIdx + 1] = face.n[1];
        normals[pIdx + 2] = face.n[2];

        colors[pIdx] = cr;
        colors[pIdx + 1] = cg;
        colors[pIdx + 2] = cb;
        vCursor++;
      }

      indices[iCursor++] = baseVertex;
      indices[iCursor++] = baseVertex + 1;
      indices[iCursor++] = baseVertex + 2;
      indices[iCursor++] = baseVertex;
      indices[iCursor++] = baseVertex + 2;
      indices[iCursor++] = baseVertex + 3;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

/**
 * 破壊可能オブジェクト用の「複合マイクロボクセル形状」カタログ
 * 単一の直方体を廃止し、角の丸み・段差彫刻・風化欠け・苔ボクセルを組み立てる
 */

/**
 * 任意の3軸回転 { x, y, z, w, h, d, color, ao, rx, ry, rz } を持つロックパーツ群を
 * 頂点・法線ごと回転焼き込みして1つの BufferGeometry へ高速結合する（案②：角度付きロック造形用・1ドローコール）
 */
export function mergeOrientedBoxesToGeometry(boxes, offsetX = 0, offsetY = 0, offsetZ = 0) {
  const numBoxes = boxes.length;
  if (numBoxes === 0) return null;
  const positions = new Float32Array(numBoxes * 24 * 3);
  const normals = new Float32Array(numBoxes * 24 * 3);
  const colors = new Float32Array(numBoxes * 24 * 3);
  const indices = new Uint32Array(numBoxes * 36);

  const tmpCol = new THREE.Color();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const quat = new THREE.Quaternion();
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();

  let vCursor = 0;
  let iCursor = 0;

  for (let b = 0; b < numBoxes; b++) {
    const box = boxes[b];
    const ao = box.ao !== undefined ? box.ao : 1.0;
    const rx = box.rx || 0;
    const ry = box.ry || 0;
    const rz = box.rz || 0;
    const hasRot = rx !== 0 || ry !== 0 || rz !== 0;

    if (hasRot) {
      euler.set(rx, ry, rz, 'YXZ');
      quat.setFromEuler(euler);
    }

    tmpCol.setHex(box.color);

    for (let f = 0; f < 6; f++) {
      const face = UNIT_BOX_FACES[f];
      const baseVertex = vCursor;

      vNorm.set(face.n[0], face.n[1], face.n[2]);
      if (hasRot) vNorm.applyQuaternion(quat).normalize();

      // 斜め回転面にも自然な方向陰影を付与
      const dirShade = hasRot
        ? 0.68 + 0.38 * (vNorm.y * 0.5 + 0.5) + 0.06 * vNorm.x
        : face.shade;
      const mul = ao * dirShade;
      const cr = Math.min(1, tmpCol.r * mul);
      const cg = Math.min(1, tmpCol.g * mul);
      const cb = Math.min(1, tmpCol.b * mul);

      for (let k = 0; k < 4; k++) {
        const pt = face.v[k];
        vPos.set(pt[0] * box.w, pt[1] * box.h, pt[2] * box.d);
        if (hasRot) vPos.applyQuaternion(quat);

        const pIdx = vCursor * 3;
        positions[pIdx] = box.x - offsetX + vPos.x;
        positions[pIdx + 1] = box.y - offsetY + vPos.y;
        positions[pIdx + 2] = box.z - offsetZ + vPos.z;

        normals[pIdx] = vNorm.x;
        normals[pIdx + 1] = vNorm.y;
        normals[pIdx + 2] = vNorm.z;

        colors[pIdx] = cr;
        colors[pIdx + 1] = cg;
        colors[pIdx + 2] = cb;
        vCursor++;
      }

      indices[iCursor++] = baseVertex;
      indices[iCursor++] = baseVertex + 1;
      indices[iCursor++] = baseVertex + 2;
      indices[iCursor++] = baseVertex;
      indices[iCursor++] = baseVertex + 2;
      indices[iCursor++] = baseVertex + 3;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

/**
 * 3D折れ線点列 [[x,y,z], ...] から、不規則に折れ曲がる発光亀裂セグメント群を生成して targetBoxes へ追加する
 */
export function appendCrackSegments(targetBoxes, points, thickness = 0.08, depth = 0.08, color = 0xffffff, taperTip = true) {
  if (!points || points.length < 2) return;
  const zAxis = new THREE.Vector3(0, 0, 1);
  const segDir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) continue;

    segDir.set(dx / len, dy / len, dz / len);
    q.setFromUnitVectors(zAxis, segDir);
    e.setFromQuaternion(q, 'YXZ');

    // 先端に向かって細く尖らせることで自然なひび割れ感を演出
    const tFrac = points.length > 2 ? i / (points.length - 2) : 0;
    const scaleW = taperTip ? (1.12 - tFrac * 0.42) : 1.0;

    targetBoxes.push({
      x: (a[0] + b[0]) * 0.5,
      y: (a[1] + b[1]) * 0.5,
      z: (a[2] + b[2]) * 0.5,
      w: thickness * scaleW,
      h: depth * scaleW,
      d: len + thickness * 0.45,
      color,
      ao: 1.0,
      rx: e.x,
      ry: e.y,
      rz: e.z,
    });
  }
}

export function createSculptedDestructibleBoxes(style, w, h, d, seed = 1) {
  const boxes = [];
  const stonePalette = [0x4c565a, 0x576267, 0x424b4f, 0x626e73, 0x3b4347];
  const mossPalette = [0x2e4f2c, 0x3b6636, 0x254025, 0x487840];
  const pickStone = (i) => stonePalette[Math.abs(Math.floor(hash3(seed + i * 1.7, i * 3.1, seed) * stonePalette.length)) % stonePalette.length];
  const pickMoss = (i) => mossPalette[Math.abs(Math.floor(hash3(seed + i * 2.3, i * 1.9, seed) * mossPalette.length)) % mossPalette.length];

  if (style === 'column') {
    // 古代神殿の段差円柱（丸みのある十字八角断面＋上下の彫刻リング＋溝＋苔）
    const rX = w * 0.5;
    const rZ = d * 0.5;
    // 上下の幅広モールディング帯
    boxes.push({ x: 0, y: -h * 0.43, z: 0, w: w * 0.98, h: h * 0.14, d: d * 0.98, color: pickStone(1), ao: 0.85 });
    boxes.push({ x: 0, y: h * 0.43, z: 0, w: w * 1.0, h: h * 0.14, d: d * 1.0, color: pickStone(2), ao: 1.02 });
    boxes.push({ x: 0, y: -h * 0.31, z: 0, w: w * 0.86, h: h * 0.1, d: d * 0.86, color: pickStone(3), ao: 0.92 });
    boxes.push({ x: 0, y: h * 0.31, z: 0, w: w * 0.88, h: h * 0.1, d: d * 0.88, color: pickStone(4), ao: 0.98 });

    // 柱身の八角形ボクセル断面（2つの交差直方体＋縦フルーティング溝リブ）
    const shaftH = h * 0.62;
    boxes.push({ x: 0, y: 0, z: 0, w: w * 0.82, h: shaftH, d: d * 0.54, color: pickStone(5), ao: 0.94 });
    boxes.push({ x: 0, y: 0, z: 0, w: w * 0.54, h: shaftH, d: d * 0.82, color: pickStone(6), ao: 0.96 });
    boxes.push({ x: 0, y: 0, z: 0, w: w * 0.68, h: shaftH, d: d * 0.68, color: pickStone(7), ao: 0.9 });

    // 風化して飛び出た石鼓（ドラム）ブロック＆苔パッチ
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + seed;
      const py = (hash3(seed, i, 2) - 0.5) * shaftH * 0.75;
      const isMoss = hash3(seed, i, 9) > 0.58;
      boxes.push({
        x: Math.cos(ang) * rX * 0.72,
        y: py,
        z: Math.sin(ang) * rZ * 0.72,
        w: 0.34,
        h: isMoss ? 0.28 : 0.42,
        d: 0.34,
        color: isMoss ? pickMoss(i) : pickStone(i + 10),
        ao: isMoss ? 0.92 : 0.88,
      });
    }
  } else if (style === 'beam') {
    // 古代神殿の彫刻石梁（軒の歯飾りデンティル＋段差フリーズ＋上面の苔）
    boxes.push({ x: 0, y: -h * 0.25, z: 0, w: w * 0.94, h: h * 0.42, d: d * 0.82, color: pickStone(1), ao: 0.84 });
    boxes.push({ x: 0, y: h * 0.12, z: 0, w: w * 0.98, h: h * 0.34, d: d * 0.96, color: pickStone(2), ao: 0.96 });
    boxes.push({ x: 0, y: h * 0.38, z: 0, w: w * 1.02, h: h * 0.24, d: d * 1.04, color: pickStone(3), ao: 1.04 });

    // 側面の歯飾りブロック（細かいピクセル段差）
    const alongX = w >= d;
    const span = alongX ? w : d;
    const teeth = Math.max(3, Math.floor(span / 0.85));
    for (let i = 0; i < teeth; i++) {
      const off = -span * 0.44 + (i / Math.max(1, teeth - 1)) * span * 0.88;
      for (const side of [-1, 1]) {
        boxes.push({
          x: alongX ? off : side * w * 0.48,
          y: h * 0.14,
          z: alongX ? side * d * 0.48 : off,
          w: alongX ? 0.38 : 0.22,
          h: h * 0.22,
          d: alongX ? 0.22 : 0.38,
          color: pickStone(i + 20),
          ao: 0.92,
        });
      }
      if (hash3(seed, i, 5) > 0.48) {
        boxes.push({
          x: alongX ? off : (hash3(seed, i, 7) - 0.5) * w * 0.5,
          y: h * 0.52,
          z: alongX ? (hash3(seed, i, 7) - 0.5) * d * 0.5 : off,
          w: 0.62,
          h: 0.16,
          d: 0.62,
          color: pickMoss(i),
          ao: 0.98,
        });
      }
    }
  } else if (style === 'wall') {
    // 崩れかけた石積み壁（互い違いの飛び出し石材コース＋欠けたエッジ＋苔の塊）
    const alongX = w >= d;
    const span = alongX ? w : d;
    const thick = alongX ? d : w;
    const rows = Math.max(3, Math.round(h / 0.65));
    const cols = Math.max(2, Math.round(span / 0.95));
    const rowH = h / rows;
    const colW = span / cols;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // 最上段の端を少しランダムに欠けさせて「崩落遺跡感」を出す
        if (r === rows - 1 && (c === 0 || c === cols - 1) && hash3(seed, r, c) > 0.62) continue;

        const jitter = (hash3(seed + r, c * 2.1, r * 3.7) - 0.5) * 0.18;
        const posAlong = -span * 0.5 + colW * (c + 0.5) + (r % 2 === 0 ? 0.06 : -0.06);
        const posY = -h * 0.5 + rowH * (r + 0.5);
        const tVar = thick * (0.86 + hash3(c, r, seed) * 0.24);
        const isTop = r === rows - 1;

        boxes.push({
          x: alongX ? posAlong : jitter,
          y: posY,
          z: alongX ? jitter : posAlong,
          w: alongX ? colW * 0.96 : tVar,
          h: rowH * 0.96,
          d: alongX ? tVar : colW * 0.96,
          color: pickStone(r * 7 + c),
          ao: 0.78 + (r / rows) * 0.24,
        });

        if (isTop && hash3(c, seed, 8) > 0.45) {
          boxes.push({
            x: alongX ? posAlong : 0,
            y: posY + rowH * 0.54,
            z: alongX ? 0 : posAlong,
            w: alongX ? colW * 0.72 : thick * 0.75,
            h: 0.18,
            d: alongX ? thick * 0.75 : colW * 0.72,
            color: pickMoss(c + r),
            ao: 0.98,
          });
        }
      }
    }
  } else if (style === 'ledge' || style === 'bridge') {
    // 張り出し断崖バルコニー／崩落石橋（不揃いな敷石スラブ＋下側の段々石積み＋苔縁）
    const colsX = Math.max(2, Math.round(w / 1.1));
    const colsZ = Math.max(2, Math.round(d / 1.1));
    const cellW = w / colsX;
    const cellD = d / colsZ;

    // 下側の段々になった支え石（直方体の底を削り取って自然な岩盤・アーチ形状に）
    boxes.push({ x: 0, y: -h * 0.22, z: 0, w: w * 0.78, h: h * 0.52, d: d * 0.78, color: pickStone(1), ao: 0.72 });
    boxes.push({ x: 0, y: -h * 0.04, z: 0, w: w * 0.92, h: h * 0.44, d: d * 0.92, color: pickStone(2), ao: 0.84 });

    for (let ix = 0; ix < colsX; ix++) {
      for (let iz = 0; iz < colsZ; iz++) {
        const px = -w * 0.5 + cellW * (ix + 0.5);
        const pz = -d * 0.5 + cellD * (iz + 0.5);
        const n = hash3(seed + ix * 3.1, iz * 4.3, 2);
        const slabH = h * (0.42 + n * 0.16);
        boxes.push({
          x: px,
          y: h * 0.5 - slabH * 0.5,
          z: pz,
          w: cellW * 0.95,
          h: slabH,
          d: cellD * 0.95,
          color: pickStone(ix * 5 + iz),
          ao: 0.92 + n * 0.12,
        });
        if (n > 0.64) {
          boxes.push({
            x: px + (n - 0.8) * 0.25,
            y: h * 0.5 + 0.06,
            z: pz,
            w: cellW * 0.52,
            h: 0.12,
            d: cellD * 0.52,
            color: pickMoss(ix + iz),
            ao: 1.0,
          });
        }
      }
    }
  } else if (style === 'bookshelf') {
    // 大書庫の高密度マイクロボクセル両面本棚（0.26〜0.44m粒度の古書群＋古代聖域調の風化石台座＆古木彫刻枠）
    const woodDark = 0x2f2118;
    const woodMid = 0x453124;
    const woodHi = 0x594130;
    const stoneBase = 0x434c54;
    const goldAntique = 0xb5914a;
    // 古代聖域と世界観を統一した落ち着いたアンティーク古書装丁パレット
    const bookColors = [
      0x7a3234, 0x2f4568, 0x2e5243, 0x8f6b36,
      0x523966, 0xb8ae98, 0x5c3a2b, 0x3b4e5c,
      0x6b2f3e, 0x465239, 0x7d6548, 0x3a4258,
    ];
    const pickBook = (k) => bookColors[Math.abs(Math.floor(hash3(seed + k * 2.17, k * 4.73, seed * 1.31) * bookColors.length)) % bookColors.length];

    const alongX = w >= d;
    const span = alongX ? w : d;
    const thick = alongX ? d : w;

    // 1. 中央の厚手背板（両側から本棚として見える貫通コア）
    boxes.push({
      x: 0, y: 0, z: 0,
      w: alongX ? span * 0.96 : thick * 0.22,
      h: h * 0.94,
      d: alongX ? thick * 0.22 : span * 0.96,
      color: woodDark, ao: 0.68,
    });

    // 2. 下部：古代聖域の石材と調和する段差石台座＆幅木モールディング
    boxes.push({
      x: 0, y: -h * 0.475, z: 0,
      w: alongX ? span * 1.02 : thick * 1.10,
      h: h * 0.055,
      d: alongX ? thick * 1.10 : span * 1.02,
      color: stoneBase, ao: 0.82,
    });
    boxes.push({
      x: 0, y: -h * 0.43, z: 0,
      w: alongX ? span * 1.0 : thick * 1.04,
      h: h * 0.04,
      d: alongX ? thick * 1.04 : span * 1.0,
      color: woodDark, ao: 0.86,
    });

    // 3. 上部：多段クラウンモールディング＋古金ライン＋細かいデンティル歯飾り
    boxes.push({
      x: 0, y: h * 0.435, z: 0,
      w: alongX ? span * 1.0 : thick * 1.04,
      h: h * 0.045,
      d: alongX ? thick * 1.04 : span * 1.0,
      color: woodMid, ao: 0.96,
    });
    boxes.push({
      x: 0, y: h * 0.475, z: 0,
      w: alongX ? span * 1.03 : thick * 1.12,
      h: h * 0.055,
      d: alongX ? thick * 1.12 : span * 1.03,
      color: woodHi, ao: 1.04,
    });
    boxes.push({
      x: 0, y: h * 0.415, z: 0,
      w: alongX ? span * 1.01 : thick * 1.06,
      h: 0.09,
      d: alongX ? thick * 1.06 : span * 1.01,
      color: goldAntique, ao: 1.02,
    });

    const dentils = Math.max(6, Math.floor(span / 0.65));
    for (let i = 0; i < dentils; i++) {
      const off = -span * 0.46 + (i / Math.max(1, dentils - 1)) * span * 0.92;
      for (const side of [-1, 1]) {
        boxes.push({
          x: alongX ? off : side * thick * 0.52,
          y: h * 0.445,
          z: alongX ? side * thick * 0.52 : off,
          w: alongX ? 0.24 : 0.14,
          h: 0.18,
          d: alongX ? 0.14 : 0.24,
          color: woodHi, ao: 0.98,
        });
      }
    }

    // 4. 縦の彫刻仕切り柱（両端は太めのフルーティングピラスター、中間は細柱）
    const bays = Math.max(3, Math.round(span / 2.2));
    for (let b = 0; b <= bays; b++) {
      const alongPos = -span * 0.485 + (b / bays) * span * 0.97;
      const isEnd = b === 0 || b === bays;
      const postW = isEnd ? 0.36 : 0.20;
      boxes.push({
        x: alongX ? alongPos : 0,
        y: 0,
        z: alongX ? 0 : alongPos,
        w: alongX ? postW : thick * 1.02,
        h: h * 0.86,
        d: alongX ? thick * 1.02 : postW,
        color: isEnd ? woodMid : woodDark,
        ao: isEnd ? 0.94 : 0.88,
      });
      if (isEnd) {
        // 端柱の細かな縦リブ＆古金リング
        boxes.push({
          x: alongX ? alongPos : 0,
          y: 0,
          z: alongX ? 0 : alongPos,
          w: alongX ? 0.42 : thick * 1.08,
          h: 0.14,
          d: alongX ? thick * 1.08 : 0.42,
          color: goldAntique, ao: 1.0,
        });
      }
    }

    // 5. 多段棚板＆0.28〜0.44m粒度の高密度アンティーク古書群（高さ・奥行きが不揃いな本物造形）
    const shelves = Math.max(4, Math.min(8, Math.round(h / 1.18)));
    const shelfH = (h * 0.82) / shelves;
    const baseShelfY = -h * 0.41;
    const bookRowDepth = thick * 0.34;
    const bookSideOff = thick * 0.28;
    const chunksPerRow = Math.max(8, Math.min(22, Math.round(span / 0.46)));
    const chunkW = (span * 0.92) / chunksPerRow;

    for (let s = 0; s < shelves; s++) {
      const sy = baseShelfY + s * shelfH;
      // 棚板（エッジにわずかな明暗段差）
      boxes.push({
        x: 0, y: sy + 0.055, z: 0,
        w: alongX ? span * 0.96 : thick * 0.96,
        h: 0.11,
        d: alongX ? thick * 0.96 : span * 0.96,
        color: woodMid, ao: 0.88,
      });

      for (let c = 0; c < chunksPerRow; c++) {
        const alongC = -span * 0.46 + chunkW * (c + 0.5);
        for (const side of [-1, 1]) {
          const n = hash3(seed + s * 7.13, c * 3.37, side * 11.71);
          if (n < 0.07) continue; // 抜き取った隙間を作って生活感を出す
          const n2 = hash3(c * 2.9, s * 5.1, side * 3.7 + seed);
          const bh = shelfH * (0.52 + n * 0.34);
          const bd = bookRowDepth * (0.68 + n2 * 0.34);
          const py = sy + 0.11 + bh * 0.5;
          const outShift = (n2 - 0.5) * 0.10;
          const bwActual = chunkW * (0.74 + n * 0.20);
          const isArcaneTome = n > 0.90;
          const bColor = isArcaneTome
            ? (n2 > 0.5 ? 0xc084fc : 0xf472b6)
            : pickBook(s * 29 + c * 7 + (side > 0 ? 3 : 0));
          boxes.push({
            x: alongX ? alongC : side * (bookSideOff + outShift),
            y: py,
            z: alongX ? side * (bookSideOff + outShift) : alongC,
            w: alongX ? bwActual : bd,
            h: bh,
            d: alongX ? bd : bwActual,
            color: bColor,
            ao: isArcaneTome ? 1.18 : (0.86 + n * 0.18),
          });
        }
      }
    }

    // 6. 本棚の前面に掛けられた細密スライド式書庫梯子（ラダー）＆上部古金レール
    const ladOff = span * 0.18;
    for (const side of [-1, 1]) {
      const faceZ = side * (thick * 0.52);
      // 上部真鍮レール
      boxes.push({
        x: alongX ? 0 : faceZ,
        y: h * 0.36,
        z: alongX ? faceZ : 0,
        w: alongX ? span * 0.92 : 0.08,
        h: 0.08,
        d: alongX ? 0.08 : span * 0.92,
        color: goldAntique, ao: 1.05,
      });
      // 梯子の2本縦レール（片面のみ非対称配置でリアルに）
      const lPos = side > 0 ? ladOff : -ladOff;
      for (const lr of [-0.28, 0.28]) {
        boxes.push({
          x: alongX ? lPos + lr : faceZ,
          y: -h * 0.05,
          z: alongX ? faceZ : lPos + lr,
          w: alongX ? 0.09 : 0.10,
          h: h * 0.80,
          d: alongX ? 0.10 : 0.09,
          color: woodHi, ao: 0.98,
        });
      }
      // 梯子の横段（6段）
      for (let r = 0; r < 6; r++) {
        const ry = -h * 0.38 + r * (h * 0.135);
        boxes.push({
          x: alongX ? lPos : faceZ,
          y: ry,
          z: alongX ? faceZ : lPos,
          w: alongX ? 0.56 : 0.08,
          h: 0.07,
          d: alongX ? 0.08 : 0.56,
          color: woodMid, ao: 0.96,
        });
      }
    }
  } else if (style === 'bookStack') {
    // 大ホール床の緻密な積み本クラスター（2〜3の小さな本の山が寄り添い、1冊ずつ表紙＋ページ束＋背表紙を彫刻）
    const bookPalette = [0x7a3234, 0x2f4568, 0x2e5243, 0x523966, 0x5c3a2b, 0x8f6b36, 0x3b4e5c];
    const pageColor = 0xd6ccb6;
    const goldBand = 0xb5914a;

    // メインの積書山＋寄り添う小山2つ（全体が有機的なシルエットに）
    const subPiles = [
      { ox: -w * 0.14, oz: -d * 0.08, pw: w * 0.64, pd: d * 0.64, ph: h * 0.98 },
      { ox:  w * 0.24, oz:  d * 0.16, pw: w * 0.46, pd: d * 0.46, ph: h * 0.68 },
      { ox:  w * 0.16, oz: -d * 0.24, pw: w * 0.42, pd: d * 0.42, ph: h * 0.48 },
    ];

    subPiles.forEach((pile, pIdx) => {
      const tiers = Math.max(3, Math.round(pile.ph / 0.28));
      const tierH = pile.ph / tiers;
      for (let t = 0; t < tiers; t++) {
        const frac = t / Math.max(1, tiers - 1);
        const shrink = 1.0 - frac * 0.26;
        const n1 = hash3(seed + pIdx * 13.7 + t * 5.3, t * 2.1, pIdx + 1.7);
        const n2 = hash3(seed + pIdx * 9.1 + t * 3.7, t * 6.9, pIdx + 4.1);
        const bx = pile.ox + (n1 - 0.5) * pile.pw * 0.20;
        const bz = pile.oz + (n2 - 0.5) * pile.pd * 0.20;
        const bw = pile.pw * shrink * (0.82 + n1 * 0.20);
        const bd = pile.pd * shrink * (0.82 + n2 * 0.20);
        const py = -h * 0.5 + tierH * (t + 0.5);
        const coverCol = bookPalette[Math.abs(Math.floor(n1 * 97 + t * 5 + pIdx * 3)) % bookPalette.length];

        // クリーム色のページ束
        boxes.push({
          x: bx, y: py, z: bz,
          w: bw * 0.90, h: tierH * 0.62, d: bd * 0.90,
          color: pageColor, ao: 0.94,
        });
        // 上下の革表紙
        boxes.push({
          x: bx, y: py + tierH * 0.36, z: bz,
          w: bw, h: tierH * 0.22, d: bd,
          color: coverCol, ao: 1.0,
        });
        boxes.push({
          x: bx, y: py - tierH * 0.36, z: bz,
          w: bw, h: tierH * 0.22, d: bd,
          color: coverCol, ao: 0.80,
        });
        // 背表紙＆古金アクセント帯
        const spineX = (t % 2 === 0) ? (bx - bw * 0.45) : (bx + bw * 0.45);
        boxes.push({
          x: spineX, y: py, z: bz,
          w: bw * 0.12, h: tierH * 0.86, d: bd * 0.98,
          color: coverCol, ao: 0.88,
        });
        if (n2 > 0.62) {
          boxes.push({
            x: spineX, y: py, z: bz,
            w: bw * 0.14, h: tierH * 0.22, d: bd * 0.32,
            color: goldBand, ao: 1.02,
          });
        }
      }
    });
  } else if (style === 'libBridge') {
    // 大書庫のゴシック石木アーチ書庫ブリッジ（古代聖域石材＋古木デッキ＋細密コーベル＆古金縁）
    const stoneDark = 0x363f47;
    const stoneMid = 0x47525c;
    const woodDark = 0x35251a;
    const woodMid = 0x4e3727;
    const goldAntique = 0xb5914a;
    const alongX = w >= d;
    const span = alongX ? w : d;

    // 階段状に絞り込んだ下側石アーチ桁
    boxes.push({ x: 0, y: -h * 0.34, z: 0, w: w * 0.82, h: h * 0.32, d: d * 0.82, color: stoneDark, ao: 0.72 });
    boxes.push({ x: 0, y: -h * 0.08, z: 0, w: w * 0.94, h: h * 0.36, d: d * 0.94, color: stoneMid, ao: 0.86 });
    // 上面の細かな石板＆古木枠歩道
    boxes.push({ x: 0, y: h * 0.24, z: 0, w: w * 0.98, h: h * 0.34, d: d * 0.98, color: woodMid, ao: 0.96 });

    const colsX = Math.max(2, Math.round(w / 1.35));
    const colsZ = Math.max(2, Math.round(d / 1.35));
    const cellW = (w * 0.84) / colsX;
    const cellD = (d * 0.84) / colsZ;
    for (let ix = 0; ix < colsX; ix++) {
      for (let iz = 0; iz < colsZ; iz++) {
        const n = hash3(seed + ix * 3.1, iz * 4.3, 2.1);
        boxes.push({
          x: -w * 0.42 + cellW * (ix + 0.5),
          y: h * 0.43,
          z: -d * 0.42 + cellD * (iz + 0.5),
          w: cellW * 0.90,
          h: 0.14 + n * 0.04,
          d: cellD * 0.90,
          color: (ix + iz) % 2 === 0 ? 0x4c5868 : 0x3c4756,
          ao: 0.94 + n * 0.10,
        });
      }
    }

    // 側面の細かな持ち送りブラケット＆古金デンティル
    const brackets = Math.max(4, Math.floor(span / 1.15));
    for (let i = 0; i < brackets; i++) {
      const off = -span * 0.44 + (i / Math.max(1, brackets - 1)) * span * 0.88;
      for (const side of [-1, 1]) {
        boxes.push({
          x: alongX ? off : side * w * 0.49,
          y: h * 0.12,
          z: alongX ? side * d * 0.49 : off,
          w: alongX ? 0.28 : 0.18,
          h: h * 0.32,
          d: alongX ? 0.18 : 0.28,
          color: woodDark, ao: 0.90,
        });
        boxes.push({
          x: alongX ? off : side * w * 0.50,
          y: h * 0.32,
          z: alongX ? side * d * 0.50 : off,
          w: alongX ? 0.22 : 0.14,
          h: 0.12,
          d: alongX ? 0.14 : 0.22,
          color: goldAntique, ao: 1.02,
        });
      }
    }
  } else if (style === 'libPillar') {
    // 大書庫の高密度ゴシック多層柱（古代聖域の円柱と同調する八角フルーティング溝＋多段柱頭＆古金リング）
    const colDark = 0x37404c;
    const colMid = 0x485361;
    const colHi = 0x586575;
    const woodTrim = 0x463123;
    const goldBand = 0xb5914a;

    // 多段基壇＆柱頭モールディング（細かい段差で巨大感を演出）
    boxes.push({ x: 0, y: -h * 0.47, z: 0, w: w * 1.08, h: h * 0.06, d: d * 1.08, color: colDark, ao: 0.82 });
    boxes.push({ x: 0, y: -h * 0.425, z: 0, w: w * 0.98, h: h * 0.045, d: d * 0.98, color: woodTrim, ao: 0.90 });
    boxes.push({ x: 0, y: -h * 0.39, z: 0, w: w * 0.92, h: 0.16, d: d * 0.92, color: goldBand, ao: 1.02 });

    boxes.push({ x: 0, y: h * 0.47, z: 0, w: w * 1.10, h: h * 0.06, d: d * 1.10, color: colHi, ao: 1.04 });
    boxes.push({ x: 0, y: h * 0.425, z: 0, w: w * 1.00, h: h * 0.045, d: d * 1.00, color: woodTrim, ao: 0.98 });
    boxes.push({ x: 0, y: h * 0.39, z: 0, w: w * 0.94, h: 0.16, d: d * 0.94, color: goldBand, ao: 1.04 });

    // 柱身の八角断面コア
    const shaftH = h * 0.78;
    boxes.push({ x: 0, y: 0, z: 0, w: w * 0.82, h: shaftH, d: d * 0.52, color: colMid, ao: 0.94 });
    boxes.push({ x: 0, y: 0, z: 0, w: w * 0.52, h: shaftH, d: d * 0.82, color: colDark, ao: 0.90 });
    boxes.push({ x: 0, y: 0, z: 0, w: w * 0.70, h: shaftH, d: d * 0.70, color: colMid, ao: 0.96 });

    // 柱身周囲の細かい縦フルーティングリブ（8本）＋中間古金バンド（2段）
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      boxes.push({
        x: Math.cos(ang) * w * 0.39,
        y: 0,
        z: Math.sin(ang) * d * 0.39,
        w: 0.20,
        h: shaftH * 0.96,
        d: 0.20,
        color: i % 2 === 0 ? colHi : colDark,
        ao: 0.96,
      });
    }
    for (const bandY of [-h * 0.16, h * 0.16]) {
      boxes.push({ x: 0, y: bandY, z: 0, w: w * 0.90, h: 0.18, d: d * 0.90, color: goldBand, ao: 1.02 });
    }
  } else if (style === 'stalactite') {
    // マイクロボクセル巨大鍾乳石（14〜22段の高密度テーパー＋4面の細かい縦ひだ＋暗苔＋蒼晶脈）
    const rockCols = [0x24323e, 0x2d3e4c, 0x374a5a, 0x1e2a34, 0x435869];
    const mossCols = [0x1c3a2b, 0x274c39, 0x325e46];
    const tiers = Math.max(12, Math.min(20, Math.round(h / 0.65)));
    const tierH = h / tiers;
    for (let i = 0; i < tiers; i++) {
      const t = i / Math.max(1, tiers - 1);
      const py = h * 0.5 - (i + 0.5) * tierH;
      const taper = Math.pow(1.0 - t * 0.88, 1.18);
      const sw = Math.max(0.24, w * taper);
      const sd = Math.max(0.24, d * taper);
      const n = hash3(i, seed, 11.3);
      const n2 = hash3(i, seed, 23.7);
      const jx = (n - 0.5) * 0.18 * (1 - t);
      const jz = (n2 - 0.5) * 0.18 * (1 - t);
      const col = t > 0.82 ? 0x6292b0 : rockCols[Math.floor(n * rockCols.length) % rockCols.length];
      boxes.push({
        x: jx, y: py, z: jz, w: sw, h: tierH + 0.05, d: sd,
        color: col, ao: 0.70 + (1 - t) * 0.26 + (n - 0.5) * 0.12,
      });
      // 4方向の細密な鍾乳石縦ひだ（キューブ粒度を細かくしてリアルな洞窟岩に！）
      if (i >= 1 && i < tiers - 2) {
        const ribCount = t < 0.5 ? 4 : 2;
        for (let r = 0; r < ribCount; r++) {
          const ang = (r / ribCount) * Math.PI * 2 + i * 0.55 + seed;
          const rn = hash3(i * 3 + r, seed, 4.7);
          const rw = Math.max(0.18, sw * (0.28 + rn * 0.16));
          const rd = Math.max(0.18, sd * (0.28 + rn * 0.16));
          boxes.push({
            x: jx + Math.cos(ang) * sw * 0.36,
            y: py + (rn - 0.5) * tierH * 0.25,
            z: jz + Math.sin(ang) * sd * 0.36,
            w: rw, h: tierH * (0.95 + rn * 0.55), d: rd,
            color: rockCols[(i + r) % rockCols.length],
            ao: 0.64 + rn * 0.22,
          });
        }
      }
    }
    // 根元の細かい暗苔＆数本の鋭い蒼晶欠片
    for (let m = 0; m < 5; m++) {
      const ma = (m / 5) * Math.PI * 2 + seed;
      const mn = hash3(m, seed, 8.1);
      boxes.push({
        x: Math.cos(ma) * w * 0.34, y: h * 0.5 - tierH * (0.6 + mn * 1.4), z: Math.sin(ma) * d * 0.34,
        w: w * 0.24, h: tierH * (0.8 + mn * 0.7), d: d * 0.24,
        color: mossCols[m % mossCols.length], ao: 0.88,
      });
    }
    for (let c = 0; c < 2; c++) {
      const ca = c * 2.4 + seed;
      boxes.push({
        x: Math.cos(ca) * w * 0.26, y: h * (0.22 - c * 0.18), z: Math.sin(ca) * d * 0.26,
        w: 0.24, h: 0.82, d: 0.24, color: c === 0 ? 0x38bdf8 : 0xbae6fd, ao: 1.28,
      });
    }
  } else if (style === 'cavernCeiling') {
    // マイクロボクセル破壊可能天井岩盤（6×6級の高密度ゴツゴツ岩盤＋無数の鋭い小鍾乳石＋暗苔＋蒼晶コア）
    const rockCols = [0x202d38, 0x293846, 0x334454, 0x1a242e, 0x3c5061];
    const mossCols = [0x1c3a2b, 0x264b38, 0x305c44];
    const cols = Math.max(5, Math.min(7, Math.round(w / 1.35)));
    const rows = Math.max(5, Math.min(7, Math.round(d / 1.35)));
    const cw = w / cols;
    const cd = d / rows;
    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        const nx = (ix + 0.5) / cols * 2 - 1;
        const nz = (iz + 0.5) / rows * 2 - 1;
        const edgeDist = Math.hypot(nx, nz);
        if (edgeDist > 1.24) continue; // 四隅を削って自然な不定形岩塊に！
        const cx = -w * 0.5 + (ix + 0.5) * cw;
        const cz = -d * 0.5 + (iz + 0.5) * cd;
        const n = hash3(ix, iz, seed);
        const n2 = hash3(ix + 11, iz + 5, seed);
        const segH = h * (0.48 + n * 0.34) * (1.08 - edgeDist * 0.22);
        const topY = h * 0.5 - segH * 0.5;
        boxes.push({
          x: cx, y: topY, z: cz, w: cw * 1.06, h: segH, d: cd * 1.06,
          color: rockCols[Math.floor(n * rockCols.length) % rockCols.length],
          ao: 0.62 + n * 0.28,
        });
        // 下面に垂れ下がる細密な鍾乳石突起（2段テーパー）
        if (n > 0.30) {
          const spikeH = h * (0.26 + (n - 0.30) * 0.65);
          const spY = h * 0.5 - segH - spikeH * 0.45;
          boxes.push({
            x: cx + (n2 - 0.5) * cw * 0.2, y: spY, z: cz + (n - 0.5) * cd * 0.2,
            w: cw * 0.54, h: spikeH, d: cd * 0.54,
            color: rockCols[(ix + iz + 1) % rockCols.length], ao: 0.72 + n2 * 0.18,
          });
          if (n > 0.62) {
            boxes.push({
              x: cx + (n2 - 0.5) * cw * 0.2, y: spY - spikeH * 0.58, z: cz + (n - 0.5) * cd * 0.2,
              w: cw * 0.26, h: spikeH * 0.55, d: cd * 0.26,
              color: 0x5c89a6, ao: 0.88,
            });
          }
        }
        if (edgeDist > 0.75 && n2 > 0.45) {
          boxes.push({
            x: cx * 0.94, y: -h * 0.08, z: cz * 0.94,
            w: cw * 0.36, h: h * (0.42 + n * 0.35), d: cd * 0.36,
            color: mossCols[(ix + iz) % mossCols.length], ao: 0.86,
          });
        }
      }
    }
    // 下面中央の煌めく蒼晶クラスター（「撃てば落ちる」視覚サイン）
    for (let k = 0; k < 4; k++) {
      const ka = (k / 4) * Math.PI * 2 + seed;
      const kr = k === 0 ? 0 : 0.65;
      boxes.push({
        x: Math.cos(ka) * kr, y: -h * (0.36 - k * 0.03), z: Math.sin(ka) * kr,
        w: k === 0 ? 0.65 : 0.42, h: k === 0 ? 1.45 : 0.95, d: k === 0 ? 0.65 : 0.42,
        color: k % 2 === 0 ? 0x38bdf8 : 0xbae6fd, ao: 1.32,
      });
    }
  } else if (style === 'cavernBridge') {
    // 豪華な古代石造り大アーチ橋（マイクロ石積み＋深い半円アーチ＋迫石リブ＋両脇石柱＆蒼晶灯籠＋欠け手すり＋蔦）
    const stoneCols = [0x3d4b56, 0x495965, 0x323f49, 0x566875, 0x43535f];
    const trimCol = 0x627584;
    const mossCols = [0x1f402f, 0x2a533d, 0x183326, 0x35664b];
    const spanAlongX = w >= d;
    const span = spanAlongX ? w : d;
    const cross = spanAlongX ? d : w;
    const segs = Math.max(14, Math.min(28, Math.round(span / 1.25)));
    const step = span / segs;

    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs;
      const archCurve = Math.sin(t * Math.PI); // 0(橋端) -> 1(アーチ頂点)
      const deckThick = Math.max(0.75, h * (1.02 - archCurve * 0.64));
      const py = h * 0.5 - deckThick * 0.5;
      const offset = -span * 0.5 + (i + 0.5) * step;
      const n = hash3(i, seed, 5.1);
      const n2 = hash3(i + 13, seed, 9.4);

      // 1. 深い半円アーチの主石材本体（左右3レーンへ分割して細密な石積み感！）
      for (let lane = -1; lane <= 1; lane++) {
        const laneOff = lane * (cross * 0.30);
        const laneW = lane === 0 ? cross * 0.36 : cross * 0.31;
        const ln = hash3(i * 3 + lane, seed, 3.3);
        boxes.push({
          x: spanAlongX ? offset : laneOff,
          y: py,
          z: spanAlongX ? laneOff : offset,
          w: spanAlongX ? step * 1.03 : laneW,
          h: deckThick * (lane === 0 ? 0.94 : 1.0),
          d: spanAlongX ? laneW : step * 1.03,
          color: stoneCols[Math.floor(ln * stoneCols.length) % stoneCols.length],
          ao: 0.68 + archCurve * 0.20 + (ln - 0.5) * 0.14,
        });
      }

      // 2. アーチ両側面の立体迫石（ヴソワール）＆装飾コーベル段差
      for (const s of [-1, 1]) {
        const edgeOff = s * (cross * 0.5 - 0.16);
        boxes.push({
          x: spanAlongX ? offset : edgeOff,
          y: py - deckThick * 0.38,
          z: spanAlongX ? edgeOff : offset,
          w: spanAlongX ? step * 0.84 : 0.56,
          h: 0.52,
          d: spanAlongX ? 0.56 : step * 0.84,
          color: i % 2 === 0 ? trimCol : stoneCols[1],
          ao: 0.72 + archCurve * 0.18,
        });
        // 路面直下の軒飾りモールディング
        boxes.push({
          x: spanAlongX ? offset : s * (cross * 0.5 + 0.06),
          y: h * 0.5 - 0.34,
          z: spanAlongX ? s * (cross * 0.5 + 0.06) : offset,
          w: spanAlongX ? step * 0.96 : 0.36,
          h: 0.34,
          d: spanAlongX ? 0.36 : step * 0.96,
          color: trimCol, ao: 0.86,
        });
      }

      // 3. 上面の豪華な古代敷石（中央3列の石畳＋両端の苔むした縁石）
      const tileLanes = 4;
      const tileW = (cross * 0.86) / tileLanes;
      for (let tl = 0; tl < tileLanes; tl++) {
        const tOff = -cross * 0.43 + (tl + 0.5) * tileW;
        const tn = hash3(i * 5 + tl, seed, 7.9);
        const isEdge = tl === 0 || tl === tileLanes - 1;
        const isMoss = isEdge ? (tn > 0.32) : (tn > 0.78);
        boxes.push({
          x: spanAlongX ? offset : tOff,
          y: h * 0.5 - 0.04 + (tn - 0.5) * 0.05,
          z: spanAlongX ? tOff : offset,
          w: spanAlongX ? step * 0.92 : tileW * 0.92,
          h: 0.20,
          d: spanAlongX ? tileW * 0.92 : step * 0.92,
          color: isMoss ? mossCols[Math.floor(tn * mossCols.length) % mossCols.length] : stoneCols[Math.floor(tn * stoneCols.length) % stoneCols.length],
          ao: isMoss ? (0.86 + tn * 0.16) : (0.88 + tn * 0.16),
        });
      }

      // 4. 両脇の豪華な古代欄干＋一定間隔の装飾石柱＆青白く輝くクリスタル灯籠！
      const isLanternPillar = i === 1 || i === segs - 2 || i === Math.floor(segs * 0.5);
      for (const s of [-1, 1]) {
        const railOff = s * (cross * 0.5 - 0.34);
        if (isLanternPillar) {
          // 豪華な装飾石柱＋台座＋笠石＋蒼晶ランタン
          boxes.push({
            x: spanAlongX ? offset : railOff, y: h * 0.5 + 0.72, z: spanAlongX ? railOff : offset,
            w: 0.76, h: 1.44, d: 0.76, color: stoneCols[1], ao: 0.92,
          });
          boxes.push({
            x: spanAlongX ? offset : railOff, y: h * 0.5 + 1.54, z: spanAlongX ? railOff : offset,
            w: 0.92, h: 0.24, d: 0.92, color: trimCol, ao: 1.02,
          });
          boxes.push({
            x: spanAlongX ? offset : railOff, y: h * 0.5 + 1.94, z: spanAlongX ? railOff : offset,
            w: 0.42, h: 0.62, d: 0.42, color: 0x38bdf8, ao: 1.34,
          });
          boxes.push({
            x: spanAlongX ? offset : railOff, y: h * 0.5 + 2.34, z: spanAlongX ? railOff : offset,
            w: 0.64, h: 0.18, d: 0.64, color: trimCol, ao: 0.96,
          });
        } else if (n > 0.20) {
          // 風化して部分的に欠けた古代石手すり（バラスター柱＋手すり笠）
          if (hash3(i, s, seed) > 0.22) {
            boxes.push({
              x: spanAlongX ? offset : railOff, y: h * 0.5 + 0.46, z: spanAlongX ? railOff : offset,
              w: 0.34, h: 0.88, d: 0.34, color: stoneCols[(i + 2) % stoneCols.length], ao: 0.86,
            });
            if (n2 > 0.30) {
              boxes.push({
                x: spanAlongX ? offset : railOff, y: h * 0.5 + 0.92, z: spanAlongX ? railOff : offset,
                w: spanAlongX ? step * 0.98 : 0.46, h: 0.20, d: spanAlongX ? 0.46 : step * 0.98,
                color: trimCol, ao: 0.96,
              });
            }
          }
        }
      }

      // 5. 橋の裏から垂れ下がる細かい暗緑の苔蔦
      if (n > 0.56) {
        const vineLen = 1.4 + n2 * 2.6;
        const sideS = i % 2 === 0 ? 1 : -1;
        const vOff = sideS * (cross * 0.5 - 0.14);
        const vSegs = 3;
        for (let vsIdx = 0; vsIdx < vSegs; vsIdx++) {
          boxes.push({
            x: spanAlongX ? offset + (vsIdx - 1) * 0.08 : vOff,
            y: py - deckThick * 0.5 - (vsIdx + 0.5) * (vineLen / vSegs),
            z: spanAlongX ? vOff : offset + (vsIdx - 1) * 0.08,
            w: 0.22 - vsIdx * 0.03, h: vineLen / vSegs + 0.04, d: 0.22 - vsIdx * 0.03,
            color: mossCols[(i + vsIdx) % mossCols.length], ao: 0.82,
          });
        }
      }
    }
  } else if (style === 'cavernRock') {
    // マイクロボクセル空中浮遊足場・飛び出し苔岩岬（キューブ粒度を大幅細分化・約5×5×6段のリアル洞窟岩塊！）
    const rockCols = [0x222f3a, 0x2b3b49, 0x354757, 0x1c2630, 0x415566];
    const mossCols = [0x1c3a2b, 0x274e3b, 0x336249, 0x162e22];
    const gx = Math.max(4, Math.min(6, Math.round(w / 1.45)));
    const gz = Math.max(4, Math.min(6, Math.round(d / 1.45)));
    const layers = Math.max(5, Math.min(8, Math.round(h / 0.55)));
    const cw = w / gx;
    const cd = d / gz;
    const lh = h / layers;

    for (let ly = 0; ly < layers; ly++) {
      const t = ly / Math.max(1, layers - 1); // 0=上面, 1=最下尖端
      const maxRad = 1.18 - Math.pow(t, 1.15) * 0.78;
      const py = h * 0.5 - (ly + 0.5) * lh;

      for (let ix = 0; ix < gx; ix++) {
        for (let iz = 0; iz < gz; iz++) {
          const u = ((ix + 0.5) / gx) * 2 - 1;
          const v = ((iz + 0.5) / gz) * 2 - 1;
          const rad = Math.hypot(u, v);
          const n = hash3(ix * 5 + ly * 11, iz * 7 + ly * 3, seed);
          if (rad > maxRad + (n - 0.45) * 0.28) continue;

          const px = u * w * 0.48 + (n - 0.5) * cw * 0.18;
          const pz = v * d * 0.48 + (hash3(iz, ix, seed + ly) - 0.5) * cd * 0.18;
          const isTopLayer = ly === 0;
          const isMoss = isTopLayer && n > 0.24;
          const col = isMoss
            ? mossCols[Math.floor(n * mossCols.length) % mossCols.length]
            : rockCols[Math.floor(n * rockCols.length) % rockCols.length];

          boxes.push({
            x: px,
            y: py + (isTopLayer ? (n - 0.5) * 0.08 : 0),
            z: pz,
            w: cw * (0.94 + n * 0.22),
            h: lh * (isTopLayer ? 0.92 : (1.02 + n * 0.28)),
            d: cd * (0.94 + n * 0.22),
            color: col,
            ao: isTopLayer ? (0.88 + n * 0.18) : THREE.MathUtils.clamp(0.90 - t * 0.40 + (n - 0.5) * 0.14, 0.44, 0.96),
          });
        }
      }
    }

    // 岩の縁から斜め＆縦に覗く細かい蒼晶クラスター（3本）＋小草パッチ
    for (let k = 0; k < 3; k++) {
      const ka = (k / 3) * Math.PI * 2 + seed;
      boxes.push({
        x: Math.cos(ka) * w * 0.34,
        y: h * 0.5 + 0.24 + (k % 2) * 0.14,
        z: Math.sin(ka) * d * 0.34,
        w: 0.24 + (k === 0 ? 0.10 : 0),
        h: 0.52 + (k === 0 ? 0.28 : 0),
        d: 0.24 + (k === 0 ? 0.10 : 0),
        color: k === 0 ? 0x38bdf8 : 0x7dd3fc,
        ao: 1.28,
      });
    }
  } else if (style === 'floorSlab') {
    // 削れる石畳床表層（目地の隙間とわずかな高低差を持つ複数枚のスラブ石＋苔目地）
    const colsX = 3;
    const colsZ = 3;
    const cellW = w / colsX;
    const cellD = d / colsZ;
    // 苔むした目地ベース
    boxes.push({ x: 0, y: -h * 0.18, z: 0, w: w * 0.98, h: h * 0.6, d: d * 0.98, color: pickMoss(1), ao: 0.76 });

    for (let ix = 0; ix < colsX; ix++) {
      for (let iz = 0; iz < colsZ; iz++) {
        const n = hash3(seed + ix * 2.7, iz * 3.9, 5);
        const px = -w * 0.5 + cellW * (ix + 0.5);
        const pz = -d * 0.5 + cellD * (iz + 0.5);
        const slabH = h * (0.82 + n * 0.22);
        boxes.push({
          x: px,
          y: -h * 0.5 + slabH * 0.5,
          z: pz,
          w: cellW * 0.89,
          h: slabH,
          d: cellD * 0.89,
          color: pickStone(ix * 3 + iz),
          ao: 0.9 + n * 0.14,
        });
      }
    }
  } else {
    // 岩冠・崩れた石塊（多層段差ボクセル岩）
    boxes.push({ x: 0, y: -h * 0.15, z: 0, w: w * 0.96, h: h * 0.7, d: d * 0.96, color: pickStone(1), ao: 0.82 });
    boxes.push({ x: 0.08, y: h * 0.18, z: -0.06, w: w * 0.76, h: h * 0.54, d: d * 0.78, color: pickStone(2), ao: 0.95 });
    boxes.push({ x: -0.06, y: h * 0.42, z: 0.05, w: w * 0.54, h: h * 0.24, d: d * 0.56, color: pickMoss(3), ao: 1.02 });
  }

  return boxes;
}

export function createSculptedDestructibleGeometry(style, w, h, d, seed = 1) {
  return mergeVoxelBoxesToGeometry(createSculptedDestructibleBoxes(style, w, h, d, seed));
}

// ジオメトリ＋元彫刻ボックス群キャッシュ（穿孔破壊時も1枚目の立体彫刻パーツをそのまま維持する）
const _destructibleDataCache = new Map();
const _rubbleChunkCache = [];

export function getCachedSculptedData(style, w, h, d, variant = 0) {
  const key = `${style}_${w.toFixed(2)}_${h.toFixed(2)}_${d.toFixed(2)}_${variant}`;
  if (_destructibleDataCache.has(key)) {
    return _destructibleDataCache.get(key);
  }
  const boxes = createSculptedDestructibleBoxes(style, w, h, d, 1.37 + variant * 13.7);
  const geometry = mergeVoxelBoxesToGeometry(boxes);
  const data = { geometry, boxes };
  _destructibleDataCache.set(key, data);
  return data;
}

export function getCachedSculptedGeometry(style, w, h, d, variant = 0) {
  return getCachedSculptedData(style, w, h, d, variant).geometry;
}

/**
 * 壁を直接破壊した際に飛び散る「不揃いに割れた石積み・苔付き大塊ジオメトリ」（4バリエーション共有）
 * 基準サイズ約 1×1×1（配置時に scale で 0.9m〜1.8m 級の大塊へ調整）
 */
export function getRubbleChunkGeometry(variantIdx = 0) {
  const v = ((variantIdx % 4) + 4) % 4;
  if (_rubbleChunkCache[v]) return _rubbleChunkCache[v];

  const stoneCols = [0x4c565a, 0x566166, 0x414a4e, 0x5f6b70, 0x3b4347];
  const mossCols = [0x2e4e2c, 0x3b6535, 0x254025];
  const seed = 7.3 + v * 19.1;
  const pickS = (i) => stoneCols[Math.abs(Math.floor(hash3(seed, i, 1.7) * 100)) % stoneCols.length];
  const pickM = (i) => mossCols[Math.abs(Math.floor(hash3(seed, i, 4.3) * 100)) % mossCols.length];

  const boxes = [];
  // コアとなる大きな割れた石積み塊（段違いの2〜3層構成で豆腐感を排除）
  boxes.push({ x: 0, y: -0.1, z: 0, w: 0.92, h: 0.64, d: 0.86, color: pickS(1), ao: 0.85 });
  boxes.push({
    x: (v % 2 === 0 ? 0.14 : -0.14),
    y: 0.22,
    z: (v < 2 ? -0.1 : 0.1),
    w: 0.72,
    h: 0.44,
    d: 0.74,
    color: pickS(2),
    ao: 0.98,
  });
  // 割れた破断面の飛び出し石材
  boxes.push({
    x: (v % 2 === 0 ? -0.28 : 0.28),
    y: -0.02,
    z: 0.22,
    w: 0.46,
    h: 0.48,
    d: 0.44,
    color: pickS(3),
    ao: 0.92,
  });
  boxes.push({
    x: 0.08,
    y: -0.26,
    z: -0.24,
    w: 0.62,
    h: 0.34,
    d: 0.48,
    color: pickS(4),
    ao: 0.74,
  });
  // 破片の角に残った苔マイクロボクセル
  boxes.push({
    x: (v % 2 === 0 ? 0.16 : -0.12),
    y: 0.46,
    z: -0.06,
    w: 0.48,
    h: 0.14,
    d: 0.46,
    color: pickM(5),
    ao: 1.02,
  });

  const geo = mergeVoxelBoxesToGeometry(boxes);
  _rubbleChunkCache[v] = geo;
  return geo;
}

/**
 * 縦に連なった複数の柱段（2〜3段）を、形を保った1本の長い円柱塊ジオメトリへ結合する
 */
export function createCombinedColumnBoxes(segmentCount, w, segH, d, seed = 1) {
  const totalH = segmentCount * segH;
  const boxes = [];
  const stonePalette = [0x4c565a, 0x576267, 0x424b4f, 0x626e73, 0x3b4347];
  const mossPalette = [0x2e4f2c, 0x3b6636, 0x254025];
  const pickS = (i) => stonePalette[Math.abs(Math.floor(hash3(seed + i * 1.7, i * 3.1, seed) * 100)) % stonePalette.length];
  const pickM = (i) => mossPalette[Math.abs(Math.floor(hash3(seed + i * 2.3, i * 1.9, seed) * 100)) % mossPalette.length];

  for (let s = 0; s < segmentCount; s++) {
    const cy = -totalH * 0.5 + segH * (s + 0.5);
    const shaftH = segH * 0.64;

    // 上下モールディングリング
    boxes.push({ x: 0, y: cy - segH * 0.43, z: 0, w: w * 0.98, h: segH * 0.14, d: d * 0.98, color: pickS(s * 9 + 1), ao: 0.86 });
    boxes.push({ x: 0, y: cy + segH * 0.43, z: 0, w: w * 1.0, h: segH * 0.14, d: d * 1.0, color: pickS(s * 9 + 2), ao: 1.0 });

    // 八角断面柱身
    boxes.push({ x: 0, y: cy, z: 0, w: w * 0.82, h: shaftH, d: d * 0.54, color: pickS(s * 9 + 3), ao: 0.94 });
    boxes.push({ x: 0, y: cy, z: 0, w: w * 0.54, h: shaftH, d: d * 0.82, color: pickS(s * 9 + 4), ao: 0.96 });
    boxes.push({ x: 0, y: cy, z: 0, w: w * 0.68, h: shaftH, d: d * 0.68, color: pickS(s * 9 + 5), ao: 0.9 });

    // 苔＆風化突起
    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI * 2 + seed + s;
      const isMoss = hash3(seed, s, k) > 0.52;
      boxes.push({
        x: Math.cos(ang) * w * 0.36,
        y: cy + (hash3(seed, k, s) - 0.5) * shaftH * 0.65,
        z: Math.sin(ang) * d * 0.36,
        w: 0.34,
        h: isMoss ? 0.28 : 0.42,
        d: 0.34,
        color: isMoss ? pickM(s + k) : pickS(s * 9 + 6 + k),
        ao: 0.92,
      });
    }
  }

  return boxes;
}

export function createCombinedColumnGeometry(segmentCount, w, segH, d, seed = 1) {
  return mergeVoxelBoxesToGeometry(createCombinedColumnBoxes(segmentCount, w, segH, d, seed));
}
