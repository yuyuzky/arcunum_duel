import * as THREE from 'three';
import { CONFIG } from '../config.js';

const GRID_CELL_SIZE = 10.0;
const INV_CELL_SIZE = 1.0 / GRID_CELL_SIZE;

/**
 * 2D空間グリッド（XZ平面）によるブロードフェーズ最適化を備えた物理エンジン
 * - 従来の軸平行ボックス（AABB）に加え、正六角形アリーナ用の水平回転ボックス（Y軸OBB）、
 *   階段を坂道のように滑らかに登れるスロープ（Ramp）、動く浮遊床＆動く壁用の動的更新（moveBox）をサポート
 * - wallGroupId により、縦に複数段積まれた破壊可能壁や柱を「同一の壁」として正確に判定する
 */
export class PhysicsWorld {
  constructor() {
    this.colliders = [];
    /** @type {Map<string, Array<object>>} */
    this.grid = new Map();
    this._nextId = 1;
    this._queryStamp = 0;
  }

  clear() {
    this.colliders.length = 0;
    this.grid.clear();
    this._nextId = 1;
    this._queryStamp = 0;
  }

  _cellCoord(v) {
    return Math.floor(v * INV_CELL_SIZE);
  }

  _cellKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _insertIntoGrid(box) {
    const minCx = this._cellCoord(box.minX);
    const maxCx = this._cellCoord(box.maxX);
    const minCz = this._cellCoord(box.minZ);
    const maxCz = this._cellCoord(box.maxZ);

    box._cells = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = this._cellKey(cx, cz);
        let bucket = this.grid.get(key);
        if (!bucket) {
          bucket = [];
          this.grid.set(key, bucket);
        }
        bucket.push(box);
        box._cells.push(key);
      }
    }
  }

  _removeFromGrid(box) {
    if (!box._cells) return;
    for (let i = 0; i < box._cells.length; i++) {
      const bucket = this.grid.get(box._cells[i]);
      if (!bucket) continue;
      const idx = bucket.indexOf(box);
      if (idx !== -1) bucket.splice(idx, 1);
    }
    box._cells = null;
  }

  _queryRegion(minX, maxX, minZ, maxZ) {
    const results = [];
    const stamp = ++this._queryStamp;
    const minCx = this._cellCoord(minX);
    const maxCx = this._cellCoord(maxX);
    const minCz = this._cellCoord(minZ);
    const maxCz = this._cellCoord(maxZ);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.grid.get(this._cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (!b.active || b._stamp === stamp) continue;
          b._stamp = stamp;
          results.push(b);
        }
      }
    }
    return results;
  }

  addBox(centerX, centerY, centerZ, width, height, depth, wallRunnable = true, blockRef = null, wallGroupId = null) {
    const id = this._nextId++;
    const hw = width * 0.5;
    const hh = height * 0.5;
    const hd = depth * 0.5;
    const box = {
      id,
      wallGroupId: wallGroupId !== null ? wallGroupId : id,
      isOBB: false,
      isRamp: false,
      cx: centerX,
      cy: centerY,
      cz: centerZ,
      hw,
      hh,
      hd,
      minX: centerX - hw,
      maxX: centerX + hw,
      minY: centerY - hh,
      maxY: centerY + hh,
      minZ: centerZ - hd,
      maxZ: centerZ + hd,
      wallRunnable,
      active: true,
      blockRef,
      _stamp: 0,
      _cells: null,
    };
    this.colliders.push(box);
    this._insertIntoGrid(box);
    return box;
  }

  /**
   * Y軸回転を持つ水平OBBコライダー（正六角形の平らな斜め壁・斜め回廊・動く浮遊魔導壁用）
   * Three.js の mesh.rotation.y = yaw と完全に一致する回転系で判定する
   */
  addOrientedBox(centerX, centerY, centerZ, width, height, depth, yaw = 0, wallRunnable = true, blockRef = null, wallGroupId = null) {
    if (Math.abs(yaw) < 1e-4) {
      return this.addBox(centerX, centerY, centerZ, width, height, depth, wallRunnable, blockRef, wallGroupId);
    }
    const id = this._nextId++;
    const hw = width * 0.5;
    const hh = height * 0.5;
    const hd = depth * 0.5;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const extX = Math.abs(cosY) * hw + Math.abs(sinY) * hd;
    const extZ = Math.abs(sinY) * hw + Math.abs(cosY) * hd;

    const box = {
      id,
      wallGroupId: wallGroupId !== null ? wallGroupId : id,
      isOBB: true,
      isRamp: false,
      cx: centerX,
      cy: centerY,
      cz: centerZ,
      hw,
      hh,
      hd,
      yaw,
      cosY,
      sinY,
      minX: centerX - extX,
      maxX: centerX + extX,
      minY: centerY - hh,
      maxY: centerY + hh,
      minZ: centerZ - extZ,
      maxZ: centerZ + extZ,
      wallRunnable,
      active: true,
      blockRef,
      _stamp: 0,
      _cells: null,
    };
    this.colliders.push(box);
    this._insertIntoGrid(box);
    return box;
  }

  /**
   * Y軸回転対応の滑らかなスロープ（坂道）コライダー
   * - 見た目は階段のまま、歩行・走行・下り坂の挙動を完全に滑らかな坂道にする
   * - ローカル +X（dirSign=+1）または -X（dirSign=-1）方向へ baseY -> baseY + rise に上昇
   */
  addRamp(centerX, baseY, centerZ, length, rise, width, yaw = 0, dirSign = 1, thickness = 1.15, blockRef = null, wallGroupId = null) {
    const id = this._nextId++;
    const hw = length * 0.5;
    const hd = width * 0.5;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const extX = Math.abs(cosY) * hw + Math.abs(sinY) * hd;
    const extZ = Math.abs(sinY) * hw + Math.abs(cosY) * hd;
    const minY = Math.min(baseY, baseY + rise) - thickness;
    const maxY = Math.max(baseY, baseY + rise);

    const ramp = {
      id,
      wallGroupId: wallGroupId !== null ? wallGroupId : id,
      isOBB: true,
      isRamp: true,
      cx: centerX,
      cy: (minY + maxY) * 0.5,
      cz: centerZ,
      hw,
      hh: (maxY - minY) * 0.5,
      hd,
      yaw,
      cosY,
      sinY,
      baseY,
      rise,
      rampLength: length,
      dirSign: dirSign >= 0 ? 1 : -1,
      thickness,
      minX: centerX - extX,
      maxX: centerX + extX,
      minY,
      maxY,
      minZ: centerZ - extZ,
      maxZ: centerZ + extZ,
      wallRunnable: false,
      active: true,
      blockRef,
      _stamp: 0,
      _cells: null,
    };
    this.colliders.push(ramp);
    this._insertIntoGrid(ramp);
    return ramp;
  }

  /**
   * 動く空中浮遊床・動く浮遊魔導壁の座標＆回転（任意）を空間グリッドごと高速更新
   */
  moveBox(box, newCx, newCy, newCz, newYaw = undefined) {
    if (!box) return;
    this._removeFromGrid(box);
    box.cx = newCx;
    box.cy = newCy;
    box.cz = newCz;

    if (newYaw !== undefined) {
      box.isOBB = true;
      box.yaw = newYaw;
      box.cosY = Math.cos(newYaw);
      box.sinY = Math.sin(newYaw);
    }

    if (box.isOBB) {
      const extX = Math.abs(box.cosY) * box.hw + Math.abs(box.sinY) * box.hd;
      const extZ = Math.abs(box.sinY) * box.hw + Math.abs(box.cosY) * box.hd;
      box.minX = newCx - extX;
      box.maxX = newCx + extX;
      box.minZ = newCz - extZ;
      box.maxZ = newCz + extZ;
    } else {
      box.minX = newCx - box.hw;
      box.maxX = newCx + box.hw;
      box.minZ = newCz - box.hd;
      box.maxZ = newCz + box.hd;
    }
    box.minY = newCy - box.hh;
    box.maxY = newCy + box.hh;
    if (box.active) {
      this._insertIntoGrid(box);
    }
  }

  addBoxFromBounds(minX, maxX, minY, maxY, minZ, maxZ, wallRunnable = false, blockRef = null, wallGroupId = null) {
    const id = this._nextId++;
    const box = {
      id,
      wallGroupId: wallGroupId !== null ? wallGroupId : id,
      isOBB: false,
      isRamp: false,
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
      cz: (minZ + maxZ) * 0.5,
      hw: (maxX - minX) * 0.5,
      hh: (maxY - minY) * 0.5,
      hd: (maxZ - minZ) * 0.5,
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      wallRunnable,
      active: true,
      blockRef,
      _stamp: 0,
      _cells: null,
    };
    this.colliders.push(box);
    this._insertIntoGrid(box);
    return box;
  }

  removeBox(box) {
    if (!box) return;
    box.active = false;
    this._removeFromGrid(box);
    const idx = this.colliders.indexOf(box);
    if (idx !== -1) {
      this.colliders.splice(idx, 1);
    }
  }

  _sampleRampSurfaceY(ramp, x, z, radiusPad = 0) {
    const dx = x - ramp.cx;
    const dz = z - ramp.cz;
    const lx = dx * ramp.cosY - dz * ramp.sinY;
    const lz = dx * ramp.sinY + dz * ramp.cosY;
    if (Math.abs(lx) > ramp.hw + radiusPad || Math.abs(lz) > ramp.hd + radiusPad) {
      return null;
    }
    const t = Math.max(0, Math.min(1, (lx * ramp.dirSign + ramp.hw) / Math.max(0.01, ramp.rampLength)));
    return ramp.baseY + t * ramp.rise;
  }

  _pointOverlapsBoxXZ(x, z, radius, b) {
    if (!b.isOBB) {
      return x + radius > b.minX && x - radius < b.maxX && z + radius > b.minZ && z - radius < b.maxZ;
    }
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.cosY - dz * b.sinY;
    const lz = dx * b.sinY + dz * b.cosY;
    const clx = Math.max(-b.hw, Math.min(b.hw, lx));
    const clz = Math.max(-b.hd, Math.min(b.hd, lz));
    const ex = lx - clx;
    const ez = lz - clz;
    return ex * ex + ez * ez < radius * radius;
  }

  pushFightersOutOfBox(box, fighters) {
    if (!box || !box.active || box.isRamp || !fighters) return;
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      if (f.hp <= 0) continue;
      const r = CONFIG.FIGHTER_RADIUS;
      const h = f.isSliding ? CONFIG.SLIDE_HEIGHT : CONFIG.STAND_HEIGHT;

      if (f.position.y + h <= box.minY || f.position.y >= box.maxY) continue;
      if (!this._pointOverlapsBoxXZ(f.position.x, f.position.z, r, box)) continue;

      const pushUp = box.maxY - f.position.y;
      if (pushUp <= 0.95) {
        f.position.y = box.maxY + 0.02;
        if (f.velocity.y < 0) f.velocity.y = 0;
        continue;
      }

      if (!box.isOBB) {
        const pushNegX = (f.position.x + r) - box.minX;
        const pushPosX = box.maxX - (f.position.x - r);
        const pushNegZ = (f.position.z + r) - box.minZ;
        const pushPosZ = box.maxZ - (f.position.z - r);
        const minPush = Math.min(pushNegX, pushPosX, pushNegZ, pushPosZ);
        if (minPush === pushNegX) f.position.x = box.minX - r - 0.04;
        else if (minPush === pushPosX) f.position.x = box.maxX + r + 0.04;
        else if (minPush === pushNegZ) f.position.z = box.minZ - r - 0.04;
        else f.position.z = box.maxZ + r + 0.04;
      } else {
        const dx = f.position.x - box.cx;
        const dz = f.position.z - box.cz;
        const lx = dx * box.cosY - dz * box.sinY;
        const lz = dx * box.sinY + dz * box.cosY;
        const penX = (box.hw + r) - Math.abs(lx);
        const penZ = (box.hd + r) - Math.abs(lz);
        let nlx = 0, nlz = 0, pen = 0;
        if (penX < penZ) {
          nlx = lx >= 0 ? 1 : -1;
          pen = penX + 0.04;
        } else {
          nlz = lz >= 0 ? 1 : -1;
          pen = penZ + 0.04;
        }
        const wnx = nlx * box.cosY + nlz * box.sinY;
        const wnz = -nlx * box.sinY + nlz * box.cosY;
        f.position.x += wnx * pen;
        f.position.z += wnz * pen;
      }
    }
  }

  isBoxOccupiedByFighters(box, fighters, margin = 0.25) {
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      if (f.hp <= 0) continue;
      const r = CONFIG.FIGHTER_RADIUS + margin;
      const h = f.isSliding ? CONFIG.SLIDE_HEIGHT : CONFIG.STAND_HEIGHT;
      if (
        f.position.y + h > box.minY &&
        f.position.y < box.maxY + 0.1 &&
        this._pointOverlapsBoxXZ(f.position.x, f.position.z, r, box)
      ) {
        return true;
      }
    }
    return false;
  }

  moveAndSlide(position, velocity, radius, height, dt, opts = null) {
    const isWallRunning = Boolean(opts && opts.isWallRunning);
    const preferredWallNormal = (opts && opts.preferredWallNormal) || null;
    const preferredWallGroupId = (opts && opts.preferredWallGroupId !== undefined) ? opts.preferredWallGroupId : null;

    const result = {
      onGround: false,
      hitCeiling: false,
      wallNormal: null,
      wallId: -1,
      wallGroupId: null,
    };

    const startX = position.x;
    const startZ = position.z;
    const nextX = startX + velocity.x * dt;
    const nextZ = startZ + velocity.z * dt;

    const pad = radius + CONFIG.WALL_DETECT_MARGIN + 0.4;
    const candidates = this._queryRegion(
      Math.min(startX, nextX) - pad,
      Math.max(startX, nextX) + pad,
      Math.min(startZ, nextZ) - pad,
      Math.max(startZ, nextZ) + pad
    );

    // 0. スロープ先読み高さ追従（水平衝突解決の前にYを滑らか昇降させ、踊り場・回廊の継ぎ目引っかかりを根絶！）
    if (velocity.y <= 3.2) {
      let bestPreRampY = -Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const b = candidates[i];
        if (!b.active || !b.isRamp) continue;
        const surfY = this._sampleRampSurfaceY(b, nextX, nextZ, radius * 0.55);
        if (surfY === null) continue;
        // 足元付近のスロープ面なら先読みしてスムーズに持ち上げ（上り時の段差衝突をゼロ化）
        if (position.y >= surfY - 0.98 && position.y <= surfY + 0.52) {
          if (surfY > bestPreRampY) bestPreRampY = surfY;
        }
      }
      if (bestPreRampY > -Infinity && bestPreRampY > position.y) {
        position.y = bestPreRampY;
      }
    }

    // 1. 従来の軸平行ボックス（AABB）をX/Z別々に厳密解決（壁走り時は段差誤接地抑止＋提案A自動グライド補正）
    position.x = nextX;
    this._resolveHorizontalAxis(position, velocity, radius, height, 'x', result, candidates, isWallRunning, preferredWallNormal);

    position.z = nextZ;
    this._resolveHorizontalAxis(position, velocity, radius, height, 'z', result, candidates, isWallRunning, preferredWallNormal);

    // 2. 水平回転ボックス（Y軸OBB：正六角形の平らな斜め壁・動く浮遊壁）を滑らかに押し出し解決
    this._resolveHorizontalOBBs(position, velocity, radius, height, result, candidates, isWallRunning, preferredWallNormal);

    // 3. Y軸の着地・天井衝突解決（連続スイープCCD：高速落下やオンラインラグ時の床すり抜けを完全根絶！）
    const startY = position.y;
    const nextY = startY + velocity.y * dt;
    position.y = nextY;

    let bestGroundY = -Infinity;
    let bestCeilingY = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (!b.active) continue;

      if (b.isRamp) {
        const surfY = this._sampleRampSurfaceY(b, position.x, position.z, radius * 0.55);
        if (surfY === null) continue;
        const bottomY = surfY - b.thickness;
        // スロープ上面への滑らか追従＋高速落下時のスイープ着地（床貫通ゼロ）
        if (velocity.y <= 3.2) {
          const sweptDown = startY >= surfY - 0.98 && nextY <= surfY + 0.52;
          if (sweptDown && surfY > bestGroundY) {
            bestGroundY = surfY;
          }
        } else if (velocity.y > 0) {
          const sweptUp = startY + height <= bottomY + 0.72 && nextY + height >= bottomY;
          if (sweptUp && bottomY < bestCeilingY) {
            bestCeilingY = bottomY;
          }
        }
        continue;
      }

      if (!this._pointOverlapsBoxXZ(position.x, position.z, radius, b)) continue;

      if (velocity.y <= 0) {
        // 移動前の足元が床上面付近より上にあり、移動後に床上面以下へ達したら確実に着地（厚さ1mの床も絶対貫通しない）
        if (startY >= b.maxY - 0.65 && nextY <= b.maxY + 0.02) {
          if (b.maxY > bestGroundY) bestGroundY = b.maxY;
        }
      } else {
        // 上昇時の連続スイープ天井判定
        if (startY + height <= b.minY + 0.65 && nextY + height >= b.minY - 0.02) {
          if (b.minY < bestCeilingY) bestCeilingY = b.minY;
        }
      }
    }

    if (bestGroundY > -Infinity) {
      position.y = bestGroundY;
      if (velocity.y < 0) velocity.y = 0;
      result.onGround = true;
    } else if (bestCeilingY < Infinity) {
      position.y = bestCeilingY - height;
      velocity.y = 0;
      result.hitCeiling = true;
    }

    if (!result.onGround) {
      const probe = this.detectNearbyWall(
        position,
        radius + CONFIG.WALL_DETECT_MARGIN,
        height,
        candidates,
        preferredWallNormal,
        preferredWallGroupId
      );
      if (probe) {
        result.wallNormal = probe.normal;
        result.wallId = probe.wallId;
        result.wallGroupId = probe.wallGroupId;
      }
    }

    return result;
  }

  _hasBodyOverlapXZ(testX, testY, testZ, radius, height, ignoreId, candidates) {
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (!c.active || c.id === ignoreId || c.isRamp) continue;
      if (testY + 0.04 >= c.maxY || testY + height <= c.minY) continue;
      if (this._pointOverlapsBoxXZ(testX, testZ, radius * 0.96, c)) {
        return true;
      }
    }
    return false;
  }

  _resolveHorizontalAxis(pos, vel, radius, height, axis, result, candidates, isWallRunning = false, preferredWallNormal = null) {
    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (!b.active || b.isOBB || b.isRamp) continue;

      if (pos.y + 0.02 >= b.maxY || pos.y + height <= b.minY) {
        continue;
      }

      if (
        pos.x + radius <= b.minX ||
        pos.x - radius >= b.maxX ||
        pos.z + radius <= b.minZ ||
        pos.z - radius >= b.maxZ
      ) {
        continue;
      }

      // 壁走り中は段差自動登りを無効化し、欠けた壁の足元での意図しない一瞬接地ガタつきを防止
      const stepDelta = b.maxY - pos.y;
      if (!isWallRunning && stepDelta > 0 && stepDelta <= CONFIG.STEP_UP_HEIGHT && vel.y <= 3.0) {
        if (!this._hasHeadroomBlock(pos.x, b.maxY, pos.z, radius, height, b.id, candidates)) {
          pos.y = b.maxY;
          if (vel.y < 0) vel.y = 0;
          result.onGround = true;
          continue;
        }
      }

      // 提案A（自動グライド補正）：壁走り中に被弾した小欠け・隣接継ぎ目の角へ当たった場合、
      // 進行速度をゼロに殺さず、壁法線（外側）方向へわずかに逃がして滑らかに通過する！
      if (isWallRunning && preferredWallNormal) {
        if (axis === 'x' && Math.abs(preferredWallNormal.x) < 0.28 && Math.abs(preferredWallNormal.z) > 0.72) {
          const outZ = preferredWallNormal.z > 0 ? (b.maxZ + radius + 0.004) : (b.minZ - radius - 0.004);
          const shiftZ = outZ - pos.z;
          if (shiftZ * preferredWallNormal.z > 0 && Math.abs(shiftZ) <= 0.42) {
            if (!this._hasBodyOverlapXZ(pos.x, pos.y, outZ, radius, height, b.id, candidates)) {
              pos.z = outZ;
              continue;
            }
          }
        } else if (axis === 'z' && Math.abs(preferredWallNormal.z) < 0.28 && Math.abs(preferredWallNormal.x) > 0.72) {
          const outX = preferredWallNormal.x > 0 ? (b.maxX + radius + 0.004) : (b.minX - radius - 0.004);
          const shiftX = outX - pos.x;
          if (shiftX * preferredWallNormal.x > 0 && Math.abs(shiftX) <= 0.42) {
            if (!this._hasBodyOverlapXZ(outX, pos.y, pos.z, radius, height, b.id, candidates)) {
              pos.x = outX;
              continue;
            }
          }
        }
      }

      if (axis === 'x') {
        const pushLeft = (pos.x + radius) - b.minX;
        const pushRight = b.maxX - (pos.x - radius);
        if (pushLeft < pushRight) {
          pos.x = b.minX - radius;
          if (vel.x > 0) vel.x = 0;
          if (b.wallRunnable && (!preferredWallNormal || (-preferredWallNormal.x) > 0.35)) {
            result.wallNormal = new THREE.Vector3(-1, 0, 0);
            result.wallId = b.id;
            result.wallGroupId = b.wallGroupId;
          }
        } else {
          pos.x = b.maxX + radius;
          if (vel.x < 0) vel.x = 0;
          if (b.wallRunnable && (!preferredWallNormal || preferredWallNormal.x > 0.35)) {
            result.wallNormal = new THREE.Vector3(1, 0, 0);
            result.wallId = b.id;
            result.wallGroupId = b.wallGroupId;
          }
        }
      } else {
        const pushFront = (pos.z + radius) - b.minZ;
        const pushBack = b.maxZ - (pos.z - radius);
        if (pushFront < pushBack) {
          pos.z = b.minZ - radius;
          if (vel.z > 0) vel.z = 0;
          if (b.wallRunnable && (!preferredWallNormal || (-preferredWallNormal.z) > 0.35)) {
            result.wallNormal = new THREE.Vector3(0, 0, -1);
            result.wallId = b.id;
            result.wallGroupId = b.wallGroupId;
          }
        } else {
          pos.z = b.maxZ + radius;
          if (vel.z < 0) vel.z = 0;
          if (b.wallRunnable && (!preferredWallNormal || preferredWallNormal.z > 0.35)) {
            result.wallNormal = new THREE.Vector3(0, 0, 1);
            result.wallId = b.id;
            result.wallGroupId = b.wallGroupId;
          }
        }
      }
    }
  }

  _resolveHorizontalOBBs(pos, vel, radius, height, result, candidates, isWallRunning = false, preferredWallNormal = null) {
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      for (let i = 0; i < candidates.length; i++) {
        const b = candidates[i];
        if (!b.active || !b.isOBB || b.isRamp) continue;
        if (pos.y + 0.02 >= b.maxY || pos.y + height <= b.minY) continue;

        const dx = pos.x - b.cx;
        const dz = pos.z - b.cz;
        const lx = dx * b.cosY - dz * b.sinY;
        const lz = dx * b.sinY + dz * b.cosY;

        const clx = Math.max(-b.hw, Math.min(b.hw, lx));
        const clz = Math.max(-b.hd, Math.min(b.hd, lz));
        const ex = lx - clx;
        const ez = lz - clz;
        const distSq = ex * ex + ez * ez;
        if (distSq >= radius * radius) continue;

        const stepDelta = b.maxY - pos.y;
        if (!isWallRunning && stepDelta > 0 && stepDelta <= CONFIG.STEP_UP_HEIGHT && vel.y <= 3.0) {
          if (!this._hasHeadroomBlock(pos.x, b.maxY, pos.z, radius, height, b.id, candidates)) {
            pos.y = b.maxY;
            if (vel.y < 0) vel.y = 0;
            result.onGround = true;
            continue;
          }
        }

        let nlx = 0, nlz = 0, pen = 0;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          nlx = ex / dist;
          nlz = ez / dist;
          pen = radius - dist;
        } else {
          const penX = (b.hw + radius) - Math.abs(lx);
          const penZ = (b.hd + radius) - Math.abs(lz);
          if (penX < penZ) {
            nlx = lx >= 0 ? 1 : -1;
            pen = penX;
          } else {
            nlz = lz >= 0 ? 1 : -1;
            pen = penZ;
          }
        }

        const wnx = nlx * b.cosY + nlz * b.sinY;
        const wnz = -nlx * b.sinY + nlz * b.cosY;

        // 提案A：洞窟坂道OBBなどの段差継ぎ目角に微小に引っかかった場合、速度を殺さず壁外側へ滑らかグライド
        if (isWallRunning && preferredWallNormal && pen <= 0.34) {
          const normalDot = wnx * preferredWallNormal.x + wnz * preferredWallNormal.z;
          if (normalDot < 0.45) {
            const glideDist = Math.min(0.40, pen + 0.05);
            const gx = pos.x + preferredWallNormal.x * glideDist;
            const gz = pos.z + preferredWallNormal.z * glideDist;
            if (!this._pointOverlapsBoxXZ(gx, gz, radius * 0.96, b) && !this._hasBodyOverlapXZ(gx, pos.y, gz, radius, height, b.id, candidates)) {
              pos.x = gx;
              pos.z = gz;
              moved = true;
              continue;
            }
          }
        }

        pos.x += wnx * pen;
        pos.z += wnz * pen;
        moved = true;

        const vn = vel.x * wnx + vel.z * wnz;
        if (vn < 0) {
          vel.x -= wnx * vn;
          vel.z -= wnz * vn;
        }
        if (b.wallRunnable && (!preferredWallNormal || (wnx * preferredWallNormal.x + wnz * preferredWallNormal.z) > 0.35)) {
          result.wallNormal = new THREE.Vector3(wnx, 0, wnz).normalize();
          result.wallId = b.id;
          result.wallGroupId = b.wallGroupId;
        }
      }
      if (!moved) break;
    }
  }

  _hasHeadroomBlock(x, newY, z, radius, height, ignoreId, candidates) {
    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (!b.active || b.id === ignoreId || b.isRamp) continue;
      if (
        newY + 0.05 < b.maxY &&
        newY + height > b.minY &&
        this._pointOverlapsBoxXZ(x, z, radius * 0.9, b)
      ) {
        return true;
      }
    }
    return false;
  }

  detectNearbyWall(pos, probeRadius, height, prequeried = null, preferredNormal = null, preferredGroupId = null) {
    const list = prequeried || this._queryRegion(
      pos.x - probeRadius - 0.5,
      pos.x + probeRadius + 0.5,
      pos.z - probeRadius - 0.5,
      pos.z + probeRadius + 0.5
    );

    let bestScore = Infinity;
    let bestNormal = null;
    let bestId = -1;
    let bestGroupId = null;
    const bodyLowY = pos.y + 0.25;
    const bodyHighY = pos.y + height - 0.15;
    // プレイヤー半径(0.50m)より十分に小さい許容値へ絞り、側面密着時に進行方向の継ぎ目端面を誤検出しないようにする！
    const spanPad = 0.16;
    const minFaceDist = -0.06;

    const considerFace = (signedDist, nx, nz, b) => {
      if (signedDist < minFaceDist || signedDist > probeRadius) return;
      let score = Math.abs(signedDist);
      if (preferredNormal) {
        const dot = nx * preferredNormal.x + nz * preferredNormal.z;
        if (dot > 0.72) {
          // 走行中の壁と同じ向きの面を強く優先（ヒステリシス）し、継ぎ目での90°瞬間反転を完全根絶！
          score -= 0.48;
          if (preferredGroupId !== null && b.wallGroupId === preferredGroupId) {
            score -= 0.08;
          }
        } else if (dot < 0.35) {
          score += 0.36;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        bestNormal = new THREE.Vector3(nx, 0, nz).normalize();
        bestId = b.id;
        bestGroupId = b.wallGroupId;
      }
    };

    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b.active || !b.wallRunnable || b.isRamp) continue;
      if (b.maxY - b.minY < 0.95) continue;
      if (bodyHighY < b.minY + 0.1 || bodyLowY > b.maxY - 0.05) continue;

      if (!b.isOBB) {
        if (pos.z + spanPad > b.minZ && pos.z - spanPad < b.maxZ) {
          considerFace(b.minX - pos.x, -1, 0, b);
          considerFace(pos.x - b.maxX,  1, 0, b);
        }
        if (pos.x + spanPad > b.minX && pos.x - spanPad < b.maxX) {
          considerFace(b.minZ - pos.z, 0, -1, b);
          considerFace(pos.z - b.maxZ, 0,  1, b);
        }
      } else {
        const dx = pos.x - b.cx;
        const dz = pos.z - b.cz;
        const lx = dx * b.cosY - dz * b.sinY;
        const lz = dx * b.sinY + dz * b.cosY;

        if (Math.abs(lz) <= b.hd + spanPad) {
          considerFace(-b.hw - lx, -b.cosY,  b.sinY, b);
          considerFace( lx - b.hw,  b.cosY, -b.sinY, b);
        }
        if (Math.abs(lx) <= b.hw + spanPad) {
          considerFace(-b.hd - lz, -b.sinY, -b.cosY, b);
          considerFace( lz - b.hd,  b.sinY,  b.cosY, b);
        }
      }
    }

    if (!bestNormal) return null;
    return { normal: bestNormal, wallId: bestId, wallGroupId: bestGroupId };
  }

  raycastAll(origin, direction, maxDistance) {
    const hits = [];
    const stamp = ++this._queryStamp;
    const invX = Math.abs(direction.x) > 1e-8 ? 1 / direction.x : 1e9;
    const invY = Math.abs(direction.y) > 1e-8 ? 1 / direction.y : 1e9;
    const invZ = Math.abs(direction.z) > 1e-8 ? 1 / direction.z : 1e9;

    const testBucket = (cx, cz) => {
      const bucket = this.grid.get(this._cellKey(cx, cz));
      if (!bucket) return;
      for (let i = 0; i < bucket.length; i++) {
        const b = bucket[i];
        if (!b.active || b._stamp === stamp) continue;
        b._stamp = stamp;

        if (b.isRamp) {
          // 厚み付きスロープ斜面の3軸厳密レイ交差判定（上面・下面・側面どの角度から撃っても破壊可能橋へ確実に命中！）
          const odx = origin.x - b.cx;
          const odz = origin.z - b.cz;
          const lox = odx * b.cosY - odz * b.sinY;
          const loz = odx * b.sinY + odz * b.cosY;
          const ldx = direction.x * b.cosY - direction.z * b.sinY;
          const ldz = direction.x * b.sinY + direction.z * b.cosY;

          const slope = (b.rise / Math.max(0.01, b.rampLength)) * b.dirSign;
          const yAtZero = b.baseY + b.rise * 0.5;
          const loyRel = origin.y - (yAtZero + slope * lox);
          const ldyRel = direction.y - slope * ldx;

          const rInvX = Math.abs(ldx) > 1e-8 ? 1 / ldx : 1e9;
          const rInvY = Math.abs(ldyRel) > 1e-8 ? 1 / ldyRel : 1e9;
          const rInvZ = Math.abs(ldz) > 1e-8 ? 1 / ldz : 1e9;

          const tx1 = (-b.hw - lox) * rInvX;
          const tx2 = ( b.hw - lox) * rInvX;
          let tmin = Math.min(tx1, tx2);
          let tmax = Math.max(tx1, tx2);
          let hitAxis = 0;
          let hitSign = tx1 < tx2 ? -1 : 1;

          const ty1 = (-b.thickness - loyRel) * rInvY;
          const ty2 = (0.0 - loyRel) * rInvY;
          const tyMin = Math.min(ty1, ty2);
          const tyMax = Math.max(ty1, ty2);
          if (tyMin > tmin) {
            tmin = tyMin;
            hitAxis = 1;
            hitSign = ty1 < ty2 ? -1 : 1;
          }
          tmax = Math.min(tmax, tyMax);

          const tz1 = (-b.hd - loz) * rInvZ;
          const tz2 = ( b.hd - loz) * rInvZ;
          const tzMin = Math.min(tz1, tz2);
          const tzMax = Math.max(tz1, tz2);
          if (tzMin > tmin) {
            tmin = tzMin;
            hitAxis = 2;
            hitSign = tz1 < tz2 ? -1 : 1;
          }
          tmax = Math.min(tmax, tzMax);

          if (tmax >= Math.max(0, tmin) && tmin <= maxDistance) {
            const tHit = tmin >= 0 ? tmin : tmax;
            if (tHit >= 0 && tHit <= maxDistance) {
              let wnx = 0, wny = 1, wnz = 0;
              if (hitAxis === 1) {
                const lnx = -slope * hitSign;
                const lny = hitSign;
                const nLen = Math.hypot(lnx, lny);
                wnx = (lnx / nLen) * b.cosY;
                wny = lny / nLen;
                wnz = -(lnx / nLen) * b.sinY;
              } else if (hitAxis === 0) {
                wnx = hitSign * b.cosY;
                wny = 0;
                wnz = -hitSign * b.sinY;
              } else {
                wnx = hitSign * b.sinY;
                wny = 0;
                wnz = hitSign * b.cosY;
              }
              hits.push({
                distance: tHit,
                point: origin.clone().addScaledVector(direction, tHit),
                normal: new THREE.Vector3(wnx, wny, wnz).normalize(),
                collider: b,
              });
            }
          }
          continue;
        }

        if (!b.isOBB) {
          const tx1 = (b.minX - origin.x) * invX;
          const tx2 = (b.maxX - origin.x) * invX;
          let tmin = Math.min(tx1, tx2);
          let tmax = Math.max(tx1, tx2);
          let nx = tx1 < tx2 ? -1 : 1;
          let ny = 0;
          let nz = 0;

          const ty1 = (b.minY - origin.y) * invY;
          const ty2 = (b.maxY - origin.y) * invY;
          const tyMin = Math.min(ty1, ty2);
          const tyMax = Math.max(ty1, ty2);

          if (tyMin > tmin) {
            tmin = tyMin;
            nx = 0;
            ny = ty1 < ty2 ? -1 : 1;
            nz = 0;
          }
          tmax = Math.min(tmax, tyMax);

          const tz1 = (b.minZ - origin.z) * invZ;
          const tz2 = (b.maxZ - origin.z) * invZ;
          const tzMin = Math.min(tz1, tz2);
          const tzMax = Math.max(tz1, tz2);

          if (tzMin > tmin) {
            tmin = tzMin;
            nx = 0;
            ny = 0;
            nz = tz1 < tz2 ? -1 : 1;
          }
          tmax = Math.min(tmax, tzMax);

          if (tmax >= Math.max(0, tmin) && tmin >= 0 && tmin <= maxDistance) {
            hits.push({
              distance: tmin,
              point: origin.clone().addScaledVector(direction, tmin),
              normal: new THREE.Vector3(nx, ny, nz),
              collider: b,
            });
          }
        } else {
          const odx = origin.x - b.cx;
          const odz = origin.z - b.cz;
          const lox = odx * b.cosY - odz * b.sinY;
          const loz = odx * b.sinY + odz * b.cosY;
          const ldx = direction.x * b.cosY - direction.z * b.sinY;
          const ldz = direction.x * b.sinY + direction.z * b.cosY;

          const lInvX = Math.abs(ldx) > 1e-8 ? 1 / ldx : 1e9;
          const lInvZ = Math.abs(ldz) > 1e-8 ? 1 / ldz : 1e9;

          const tx1 = (-b.hw - lox) * lInvX;
          const tx2 = ( b.hw - lox) * lInvX;
          let tmin = Math.min(tx1, tx2);
          let tmax = Math.max(tx1, tx2);
          let lnx = tx1 < tx2 ? -1 : 1;
          let lny = 0;
          let lnz = 0;

          const ty1 = (b.minY - origin.y) * invY;
          const ty2 = (b.maxY - origin.y) * invY;
          const tyMin = Math.min(ty1, ty2);
          const tyMax = Math.max(ty1, ty2);
          if (tyMin > tmin) {
            tmin = tyMin;
            lnx = 0;
            lny = ty1 < ty2 ? -1 : 1;
            lnz = 0;
          }
          tmax = Math.min(tmax, tyMax);

          const tz1 = (-b.hd - loz) * lInvZ;
          const tz2 = ( b.hd - loz) * lInvZ;
          const tzMin = Math.min(tz1, tz2);
          const tzMax = Math.max(tz1, tz2);
          if (tzMin > tmin) {
            tmin = tzMin;
            lnx = 0;
            lny = 0;
            lnz = tz1 < tz2 ? -1 : 1;
          }
          tmax = Math.min(tmax, tzMax);

          if (tmax >= Math.max(0, tmin) && tmin >= 0 && tmin <= maxDistance) {
            const wnx = lnx * b.cosY + lnz * b.sinY;
            const wnz = -lnx * b.sinY + lnz * b.cosY;
            hits.push({
              distance: tmin,
              point: origin.clone().addScaledVector(direction, tmin),
              normal: new THREE.Vector3(wnx, lny, wnz).normalize(),
              collider: b,
            });
          }
        }
      }
    };

    let cx = this._cellCoord(origin.x);
    let cz = this._cellCoord(origin.z);
    testBucket(cx, cz);

    const dx = direction.x;
    const dz = direction.z;
    const hasX = Math.abs(dx) > 1e-6;
    const hasZ = Math.abs(dz) > 1e-6;

    if (hasX || hasZ) {
      const stepX = dx > 0 ? 1 : -1;
      const stepZ = dz > 0 ? 1 : -1;
      const nextBoundaryX = (cx + (dx > 0 ? 1 : 0)) * GRID_CELL_SIZE;
      const nextBoundaryZ = (cz + (dz > 0 ? 1 : 0)) * GRID_CELL_SIZE;
      let tMaxX = hasX ? (nextBoundaryX - origin.x) / dx : Infinity;
      let tMaxZ = hasZ ? (nextBoundaryZ - origin.z) / dz : Infinity;
      const tDeltaX = hasX ? Math.abs(GRID_CELL_SIZE / dx) : Infinity;
      const tDeltaZ = hasZ ? Math.abs(GRID_CELL_SIZE / dz) : Infinity;

      let t = 0;
      let guard = 0;
      while (t <= maxDistance && guard++ < 80) {
        if (tMaxX < tMaxZ) {
          t = tMaxX;
          tMaxX += tDeltaX;
          cx += stepX;
        } else {
          t = tMaxZ;
          tMaxZ += tDeltaZ;
          cz += stepZ;
        }
        if (t > maxDistance) break;
        testBucket(cx, cz);
      }
    }

    hits.sort((a, b) => a.distance - b.distance);
    return hits;
  }

  raycast(origin, direction, maxDistance) {
    const all = this.raycastAll(origin, direction, maxDistance);
    return all.length > 0 ? all[0] : null;
  }

  getSurfaceHeightUnder(x, y, z, ignoreBlockRef = null) {
    const bucket = this.grid.get(this._cellKey(this._cellCoord(x), this._cellCoord(z)));
    if (!bucket) return -28.0;

    let bestY = -28.0;
    for (let i = 0; i < bucket.length; i++) {
      const b = bucket[i];
      if (!b.active) continue;
      if (ignoreBlockRef && b.blockRef === ignoreBlockRef) continue;
      if (b.isRamp) {
        const sy = this._sampleRampSurfaceY(b, x, z, 0);
        if (sy !== null && sy <= y + 0.55 && sy > bestY) {
          bestY = sy;
        }
        continue;
      }
      if (!b.isOBB) {
        if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
          if (b.maxY <= y + 0.55 && b.maxY > bestY) {
            bestY = b.maxY;
          }
        }
      } else {
        const dx = x - b.cx;
        const dz = z - b.cz;
        const lx = dx * b.cosY - dz * b.sinY;
        const lz = dx * b.sinY + dz * b.cosY;
        if (Math.abs(lx) <= b.hw && Math.abs(lz) <= b.hd) {
          if (b.maxY <= y + 0.55 && b.maxY > bestY) {
            bestY = b.maxY;
          }
        }
      }
    }
    return bestY;
  }

  hasSupportUnder(targetBox, ignoreBlockRef = null) {
    const eps = 0.3;
    const candidates = this._queryRegion(targetBox.minX, targetBox.maxX, targetBox.minZ, targetBox.maxZ);
    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (!b.active || b.id === targetBox.id || b.isRamp) continue;
      if (ignoreBlockRef && b.blockRef === ignoreBlockRef) continue;
      if (b.blockRef && b.blockRef.isChunk) continue;
      if (Math.abs(b.maxY - targetBox.minY) > eps) continue;
      const overlapX = Math.min(b.maxX, targetBox.maxX) - Math.max(b.minX, targetBox.minX);
      const overlapZ = Math.min(b.maxZ, targetBox.maxZ) - Math.max(b.minZ, targetBox.minZ);
      if (overlapX > 0.18 && overlapZ > 0.18) {
        return true;
      }
    }
    return false;
  }
}
