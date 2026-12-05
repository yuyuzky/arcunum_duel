import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors } from './FighterVisuals.js';

function buildMagicCircleMesh(radius, primaryHex, secondaryHex, accentHex = null) {
  const group = new THREE.Group();
  const mats = [];
  const geos = [];

  const outerRingGeo = new THREE.RingGeometry(radius * 0.88, radius, 40);
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: primaryHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  outerRing.rotation.x = -Math.PI * 0.5;
  group.add(outerRing);
  mats.push(outerRingMat);
  geos.push(outerRingGeo);

  const innerRingGeo = new THREE.RingGeometry(radius * 0.56, radius * 0.64, 32);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: secondaryHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.80,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  group.add(innerRing);
  mats.push(innerRingMat);
  geos.push(innerRingGeo);

  const barGeo = new THREE.BoxGeometry(radius * 1.72, 0.04, Math.max(0.06, radius * 0.045));
  const barMat = new THREE.MeshBasicMaterial({
    color: secondaryHex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 3; i++) {
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.rotation.y = (i / 3) * Math.PI;
    group.add(bar);
  }
  mats.push(barMat);
  geos.push(barGeo);

  const runeGeo = new THREE.BoxGeometry(Math.max(0.12, radius * 0.08), 0.05, Math.max(0.12, radius * 0.08));
  const runeMat = new THREE.MeshBasicMaterial({
    color: 0xfffbeb,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rune = new THREE.Mesh(runeGeo, runeMat);
    rune.position.set(Math.cos(a) * radius * 0.76, 0.02, Math.sin(a) * radius * 0.76);
    rune.rotation.y = -a + Math.PI * 0.25;
    group.add(rune);
  }
  mats.push(runeMat);
  geos.push(runeGeo);

  if (accentHex !== null && accentHex !== undefined) {
    const accGeo = new THREE.RingGeometry(radius * 1.03, radius * 1.13, 40);
    const accMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const accRing = new THREE.Mesh(accGeo, accMat);
    accRing.rotation.x = -Math.PI * 0.5;
    accRing.frustumCulled = false;
    group.add(accRing);
    mats.push(accMat);
    geos.push(accGeo);
  }
  group.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  return { group, mats, geos, outerRing, innerRing };
}

export class BlastConstructManager {
  constructor(scene) {
    this.scene = scene;
    this.stickyBombs = [];
    this.accelOrbs = [];
    this.ultBeams = [];
    this._seq = 1;
    this._elapsed = 0;
    this._recentScatterHit = new Map();
    this._detonatedIds = new Set();

    this._bombCoreGeo = new THREE.OctahedronGeometry(0.26, 0);
    this._bombShellGeo = new THREE.BoxGeometry(0.38, 0.38, 0.38);
    this._ringGeo = new THREE.RingGeometry(0.84, 1.0, 28);
    this._accelCoreGeo = new THREE.IcosahedronGeometry(0.20, 0);
    this._accelHaloGeo = new THREE.OctahedronGeometry(0.32, 0);
  }

  clear() {
    for (let i = this.stickyBombs.length - 1; i >= 0; i--) this._disposeBomb(this.stickyBombs[i]);
    this.stickyBombs.length = 0;
    for (let i = this.accelOrbs.length - 1; i >= 0; i--) this._disposeAccel(this.accelOrbs[i]);
    this.accelOrbs.length = 0;
    for (let i = this.ultBeams.length - 1; i >= 0; i--) this._disposeUlt(this.ultBeams[i]);
    this.ultBeams.length = 0;
    this._recentScatterHit.clear();
    this._detonatedIds.clear();
  }

  _disposeBomb(b) {
    if (!b) return;
    b.destroyed = true;
    if (b.group) this.scene.remove(b.group);
    if (b.mats) b.mats.forEach((m) => m.dispose());
  }

  _disposeAccel(o) {
    if (!o) return;
    o.destroyed = true;
    if (o.group) this.scene.remove(o.group);
    if (o.mats) o.mats.forEach((m) => m.dispose());
  }

  _disposeUlt(u) {
    if (!u) return;
    u.destroyed = true;
    if (u.group) this.scene.remove(u.group);
    if (u.mats) u.mats.forEach((m) => m.dispose());
    if (u.geos) u.geos.forEach((g) => g.dispose());
  }

  spawnStickyBomb(owner, origin, dir, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;
    const isScatter = Boolean(opts.isScatter);
    const speed = isScatter ? CONFIG.BLAST_SCATTER_SPEED : CONFIG.BLAST_BOMB_SPEED;
    const gravity = isScatter ? CONFIG.BLAST_SCATTER_GRAVITY : CONFIG.BLAST_BOMB_GRAVITY;
    const fuse = isScatter ? CONFIG.BLAST_SCATTER_FUSE : CONFIG.BLAST_BOMB_FUSE;
    const radius = isScatter ? CONFIG.BLAST_SCATTER_RADIUS : CONFIG.BLAST_BOMB_RADIUS;
    const damage = isScatter ? CONFIG.BLAST_SCATTER_DAMAGE : CONFIG.BLAST_BOMB_DAMAGE;
    const selfDamage = isScatter ? CONFIG.BLAST_SCATTER_SELF_DAMAGE : CONFIG.BLAST_BOMB_SELF_DAMAGE;
    const wallDamage = isScatter ? CONFIG.BLAST_SCATTER_WALL_DAMAGE : CONFIG.BLAST_BOMB_WALL_DAMAGE;
    const carveRadius = isScatter ? CONFIG.BLAST_SCATTER_CARVE_RADIUS : CONFIG.BLAST_BOMB_CARVE_RADIUS;
    const knockback = isScatter ? CONFIG.BLAST_SCATTER_KNOCKBACK : CONFIG.BLAST_BOMB_KNOCKBACK;
    const rocketKb = isScatter ? CONFIG.BLAST_SCATTER_ROCKET_KNOCKBACK : CONFIG.BLAST_BOMB_ROCKET_KNOCKBACK;

    const group = new THREE.Group();
    group.position.copy(origin);

    const coreMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
    const core = new THREE.Mesh(this._bombCoreGeo, coreMat);
    group.add(core);

    const shellMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shell = new THREE.Mesh(this._bombShellGeo, shellMat);
    group.add(shell);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(this._ringGeo, ringMat);
    ring.visible = false;
    group.add(ring);

    const lockMat = new THREE.MeshBasicMaterial({
      color: 0xff2244,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lockRing = new THREE.Mesh(this._ringGeo, lockMat);
    lockRing.visible = false;
    group.add(lockRing);

    // 術者の色（チーム／プレイヤーカラー）を薄く足す外殻ハロー＆カウントダウン外枠
    const accentHex = getThemeColors(owner.theme || 'blue').mid;
    const themeShellMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const themeShell = new THREE.Mesh(this._bombShellGeo, themeShellMat);
    themeShell.scale.setScalar(1.36);
    group.add(themeShell);

    const themeRingMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const themeRing = new THREE.Mesh(this._ringGeo, themeRingMat);
    themeRing.visible = false;
    group.add(themeRing);

    this.scene.add(group);

    const vel = dir.clone().normalize().multiplyScalar(speed);
    if (isScatter) vel.y += 4.2;

    const bomb = {
      id: opts.id || `bb_${owner.id}_${this._seq++}`,
      owner,
      isScatter,
      isRemote: Boolean(opts.isRemote),
      group,
      core,
      shell,
      ring,
      lockRing,
      coreMat,
      shellMat,
      ringMat,
      lockMat,
      themeShell,
      themeRing,
      themeShellMat,
      themeRingMat,
      accentHex,
      mats: [coreMat, shellMat, ringMat, lockMat, themeShellMat, themeRingMat],
      pos: origin.clone(),
      vel,
      gravity,
      stuck: false,
      stuckFighter: null,
      stuckFighterId: null,
      stuckOffset: new THREE.Vector3(),
      stuckNormal: new THREE.Vector3(0, 1, 0),
      flightAge: 0,
      fuseTimer: fuse,
      maxFuse: fuse,
      tickTimer: 0.16,
      trailTimer: 0,
      radius,
      damage,
      selfDamage,
      wallDamage,
      carveRadius,
      knockback,
      rocketKb,
      callbacks,
      destroyed: false,
    };

    this.stickyBombs.push(bomb);
    return bomb;
  }

  spawnAccelOrb(owner, origin, dir, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;

    const group = new THREE.Group();
    group.position.copy(origin);

    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const core = new THREE.Mesh(this._accelCoreGeo, coreMat);
    group.add(core);

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xff3b1f,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Mesh(this._accelHaloGeo, haloMat);
    group.add(halo);

    const accentHex = getThemeColors(owner.theme || 'blue').mid;
    const themeHaloMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const themeHalo = new THREE.Mesh(this._accelHaloGeo, themeHaloMat);
    themeHalo.scale.setScalar(1.42);
    group.add(themeHalo);

    this.scene.add(group);

    const orb = {
      id: opts.id || `ba_${owner.id}_${this._seq++}`,
      owner,
      isRemote: Boolean(opts.isRemote),
      group,
      core,
      halo,
      themeHalo,
      coreMat,
      haloMat,
      themeHaloMat,
      accentHex,
      mats: [coreMat, haloMat, themeHaloMat],
      pos: origin.clone(),
      dir: dir.clone().normalize(),
      speed: CONFIG.BLAST_ACCEL_INIT_SPEED,
      age: 0,
      maxLife: CONFIG.BLAST_ACCEL_MAX_LIFE,
      ignited: false,
      trailTimer: 0,
      callbacks,
      destroyed: false,
    };

    this.accelOrbs.push(orb);
    return orb;
  }

  startUltChannel(owner, centerPos, vfx, sound, callbacks, opts = {}) {
    if (!owner) return null;
    for (let i = this.ultBeams.length - 1; i >= 0; i--) {
      if (this.ultBeams[i].owner === owner) {
        this._disposeUlt(this.ultBeams[i]);
        this.ultBeams.splice(i, 1);
      }
    }

    const group = new THREE.Group();
    const mats = [];
    const geos = [];

    const topPos = centerPos.clone().add(new THREE.Vector3(14.0, 76.0, -11.0));
    const axisVec = new THREE.Vector3().subVectors(topPos, centerPos);
    const beamLen = axisVec.length();
    const axisDir = axisVec.clone().normalize();
    const beamMid = centerPos.clone().addScaledVector(axisDir, beamLen * 0.5);
    const beamQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axisDir);

    const coreGeo = new THREE.CylinderGeometry(1.0, 1.0, beamLen, 16, 1, true);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const accentHex = getThemeColors(owner.theme || 'blue').mid;

    const coreBeam = new THREE.Mesh(coreGeo, coreMat);
    coreBeam.position.copy(beamMid);
    coreBeam.quaternion.copy(beamQuat);
    coreBeam.scale.set(0.14, 1, 0.14);
    coreBeam.frustumCulled = false;
    group.add(coreBeam);
    mats.push(coreMat);
    geos.push(coreGeo);

    const outerGeo = new THREE.CylinderGeometry(1.0, 1.0, beamLen, 18, 1, true);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const outerBeam = new THREE.Mesh(outerGeo, outerMat);
    outerBeam.position.copy(beamMid);
    outerBeam.quaternion.copy(beamQuat);
    outerBeam.scale.set(0.32, 1, 0.32);
    outerBeam.frustumCulled = false;
    group.add(outerBeam);
    mats.push(outerMat);
    geos.push(outerGeo);

    // 術者カラーの薄い透光オーラ筒（遠距離・敵視点からでも誰のULTか一目で判別）
    const themeBeamGeo = new THREE.CylinderGeometry(1.0, 1.0, beamLen, 16, 1, true);
    const themeBeamMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const themeBeam = new THREE.Mesh(themeBeamGeo, themeBeamMat);
    themeBeam.position.copy(beamMid);
    themeBeam.quaternion.copy(beamQuat);
    themeBeam.scale.set(0.48, 1, 0.48);
    themeBeam.frustumCulled = false;
    group.add(themeBeam);
    mats.push(themeBeamMat);
    geos.push(themeBeamGeo);

    const groundY = Math.max(0.55, owner.position.y + 0.12);
    const groundCircle = buildMagicCircleMesh(7.2, 0xf97316, 0xfef08a, accentHex);
    groundCircle.group.position.set(centerPos.x, groundY, centerPos.z);
    groundCircle.group.scale.setScalar(0.2);
    group.add(groundCircle.group);
    mats.push(...groundCircle.mats);
    geos.push(...groundCircle.geos);

    const axisCircles = [];
    const ringHeights = [4.5, 13.5, 25.0, 39.0];
    const ringRadii = [3.6, 5.2, 6.8, 8.6];
    for (let i = 0; i < ringHeights.length; i++) {
      const mc = buildMagicCircleMesh(ringRadii[i], i % 2 === 0 ? 0xfef08a : 0xef4444, 0xffedd5, accentHex);
      mc.group.position.copy(centerPos).addScaledVector(axisDir, ringHeights[i]);
      mc.group.quaternion.copy(beamQuat);
      mc.group.scale.setScalar(0.01);
      group.add(mc.group);
      mats.push(...mc.mats);
      geos.push(...mc.geos);
      axisCircles.push({
        mc,
        delayFrac: i * 0.14,
        spinDir: i % 2 === 0 ? 1 : -1,
      });
    }

    const auraGeo = new THREE.IcosahedronGeometry(1.5, 1);
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const auraSphere = new THREE.Mesh(auraGeo, auraMat);
    auraSphere.position.copy(centerPos);
    auraSphere.frustumCulled = false;
    group.add(auraSphere);
    mats.push(auraMat);
    geos.push(auraGeo);

    this.scene.add(group);

    const ult = {
      id: opts.id || `bult_${owner.id}_${this._seq++}`,
      owner,
      isRemote: Boolean(opts.isRemote),
      centerPos: centerPos.clone(),
      axisDir,
      group,
      coreBeam,
      outerBeam,
      themeBeam,
      coreMat,
      outerMat,
      themeBeamMat,
      accentHex,
      groundCircle,
      axisCircles,
      auraSphere,
      auraMat,
      mats,
      geos,
      elapsed: 0,
      duration: CONFIG.BLAST_ULT_CHARGE_TIME,
      inhaleTriggered: false,
      sparkTimer: 0,
      callbacks,
      destroyed: false,
    };

    this.ultBeams.push(ult);
    return ult;
  }

  /**
   * オンライン受信：リモート敵の爆発エフェクトを正確な座標で即時再生（重複爆発を防止）
   */
  applyRemoteDetonation(ev, fighters, vfx, sound, callbacks, stage = null, physics = null, earthConstructs = null) {
    if (!ev) return;
    if (ev.projId) {
      if (this._detonatedIds.has(ev.projId)) return;
      this._detonatedIds.add(ev.projId);
      // 対応するリモート弾／ULT演出が残っていればクリーンアップ
      for (let i = this.stickyBombs.length - 1; i >= 0; i--) {
        if (this.stickyBombs[i].id === ev.projId) {
          this._disposeBomb(this.stickyBombs[i]);
          this.stickyBombs.splice(i, 1);
          break;
        }
      }
      for (let i = this.accelOrbs.length - 1; i >= 0; i--) {
        if (this.accelOrbs[i].id === ev.projId) {
          this._disposeAccel(this.accelOrbs[i]);
          this.accelOrbs.splice(i, 1);
          break;
        }
      }
      for (let i = this.ultBeams.length - 1; i >= 0; i--) {
        if (this.ultBeams[i].id === ev.projId) {
          this._disposeUlt(this.ultBeams[i]);
          this.ultBeams.splice(i, 1);
          break;
        }
      }
    }
    const pos = new THREE.Vector3(ev.px, ev.py, ev.pz);
    const radius = Number(ev.radius) || CONFIG.BLAST_BOMB_RADIUS;
    const isUlt = Boolean(ev.isUlt);
    const isScatter = Boolean(ev.isScatter);
    const accentHex = ev.theme ? getThemeColors(ev.theme).mid : null;
    if (vfx && vfx.spawnBlastExplosion) {
      vfx.spawnBlastExplosion(pos, radius, isUlt, isScatter, accentHex);
    }
    if (sound) {
      if (isUlt && sound.playBlastUltDetonate) sound.playBlastUltDetonate();
      else if (sound.playBlastExplosion) sound.playBlastExplosion(isUlt ? 2.0 : radius / 4.6);
    }
    if (callbacks && callbacks.onGroundThud) {
      let playerDist = 20;
      if (fighters && fighters.length > 0) {
        const localP = fighters.find((f) => f.isLocalPlayer);
        if (localP) playerDist = localP.position.distanceTo(pos);
      }
      const prox = THREE.MathUtils.clamp(1.0 - playerDist / (isUlt ? 115.0 : 42.0), 0.14, 1.0);
      callbacks.onGroundThud(prox * (isUlt ? 0.72 : 0.24));
      if (isUlt && callbacks.onBlastUltRumble) {
        callbacks.onBlastUltRumble(prox, 0.48);
      }
    }

    // オンライン戦：リモート敵のQ（極大爆裂）受信時も爆発範囲(52m)内の波紋状・更地崩壊を同期実行！
    if (isUlt) {
      const razeRadius = CONFIG.BLAST_ULT_RAZING_RADIUS || CONFIG.BLAST_ULT_RADIUS || 52.0;
      const razeSeed = Number(ev.seed) || 701;
      if (stage && stage.razeDestructiblesInRadius) {
        stage.razeDestructiblesInRadius(pos, razeRadius, vfx, sound, physics, null, {
          seed: razeSeed,
          isRemote: true,
          callbacks,
        });
      }
      if (earthConstructs && earthConstructs.earthWalls && earthConstructs.earthWalls.length > 0) {
        for (let wi = earthConstructs.earthWalls.length - 1; wi >= 0; wi--) {
          const ew = earthConstructs.earthWalls[wi];
          if (!ew || ew.destroyed || !ew.collider) continue;
          const dx = ew.basePos.x - pos.x;
          const dy = ew.basePos.y - pos.y;
          const dz = ew.basePos.z - pos.z;
          if (Math.hypot(dx, dy, dz) <= razeRadius + 2.0) {
            const pushD = new THREE.Vector3(dx, 0.35, dz).normalize();
            earthConstructs.damageEarthWall(ew, true, pos, pushD, physics, vfx, null, {
              isRemote: true,
              callbacks,
            });
          }
        }
      }
    }
  }

  _detonateArea(pos, owner, params, stage, physics, fighters, earthConstructs, vfx, sound, callbacks, beastConstructs = null) {
    const {
      projId = null,
      radius,
      damage,
      damageEdge = null,
      selfDamage,
      wallDamage,
      carveRadius,
      knockback,
      rocketKb = knockback,
      isUlt = false,
      isScatter = false,
      isRemote = false,
      seed = 101,
    } = params;

    if (projId) {
      if (this._detonatedIds.has(projId)) return;
      this._detonatedIds.add(projId);
      if (this._detonatedIds.size > 160) {
        const firstKey = this._detonatedIds.values().next().value;
        this._detonatedIds.delete(firstKey);
      }
    }

    const accentHex = owner ? getThemeColors(owner.theme || 'blue').mid : null;
    if (vfx && vfx.spawnBlastExplosion) {
      vfx.spawnBlastExplosion(pos, radius, isUlt, isScatter, accentHex);
    }
    if (sound) {
      if (isUlt && sound.playBlastUltDetonate) sound.playBlastUltDetonate();
      else if (sound.playBlastExplosion) sound.playBlastExplosion(isUlt ? 2.0 : radius / 4.6);
    }
    if (callbacks && callbacks.onGroundThud) {
      let playerDist = 20;
      if (fighters && fighters.length > 0) {
        const localP = fighters.find((f) => f.isLocalPlayer);
        if (localP) playerDist = localP.position.distanceTo(pos);
      }
      const prox = THREE.MathUtils.clamp(1.0 - playerDist / (isUlt ? 115.0 : 42.0), 0.14, 1.0);
      callbacks.onGroundThud(prox * (isUlt ? 0.72 : 0.24));
      if (isUlt && callbacks.onBlastUltRumble) {
        callbacks.onBlastUltRumble(prox, 0.48);
      }
    }

    // オンライン戦：ローカル術者の爆発座標＆シードを相手へ即時配信し、リモート側は視覚演出のみで終了（二重判定防止）
    if (!isRemote && callbacks && callbacks.onBlastDetonate) {
      callbacks.onBlastDetonate(owner, projId, pos, radius, isUlt, isScatter, seed);
    }
    if (isRemote) return;

    if (isUlt) {
      // Q（極大爆裂）：爆発範囲(52m)内の全破壊可能物を波紋状に一斉更地化（破壊不能地形は一切壊さない）
      const razeRadius = CONFIG.BLAST_ULT_RAZING_RADIUS || CONFIG.BLAST_ULT_RADIUS || 52.0;
      if (stage && stage.razeDestructiblesInRadius) {
        stage.razeDestructiblesInRadius(pos, razeRadius, vfx, sound, physics, owner, {
          seed,
          isRemote: false,
          callbacks,
        });
      }
      if (earthConstructs && earthConstructs.earthWalls && earthConstructs.earthWalls.length > 0) {
        for (let wi = earthConstructs.earthWalls.length - 1; wi >= 0; wi--) {
          const ew = earthConstructs.earthWalls[wi];
          if (!ew || ew.destroyed || !ew.collider) continue;
          const dx = ew.basePos.x - pos.x;
          const dy = ew.basePos.y - pos.y;
          const dz = ew.basePos.z - pos.z;
          if (Math.hypot(dx, dy, dz) <= razeRadius + 2.0) {
            const pushD = new THREE.Vector3(dx, 0.35, dz).normalize();
            earthConstructs.damageEarthWall(ew, true, pos, pushD, physics, vfx, null, {
              isRemote: false,
              callbacks,
            });
          }
        }
      }
    } else {
      if (stage && stage.damageBlocksInRadius) {
        const structRadius = radius * 0.62;
        stage.damageBlocksInRadius(pos, structRadius, wallDamage, vfx, null, physics, owner, {
          isBeam: false,
          carveRadius,
          seed,
          isRemote: Boolean(params.isRemote),
          callbacks,
        });
      }
      if (earthConstructs && earthConstructs.earthWalls && earthConstructs.earthWalls.length > 0) {
        for (let wi = earthConstructs.earthWalls.length - 1; wi >= 0; wi--) {
          const ew = earthConstructs.earthWalls[wi];
          if (!ew || ew.destroyed || !ew.collider) continue;
          const dx = ew.basePos.x - pos.x;
          const dy = ew.basePos.y - pos.y;
          const dz = ew.basePos.z - pos.z;
          if (Math.hypot(dx, dy, dz) <= radius + 1.8) {
            const pushD = new THREE.Vector3(dx, 0.3, dz).normalize();
            earthConstructs.damageEarthWall(ew, wallDamage >= 100, pos, pushD, physics, vfx, null, {
              isRemote: Boolean(params.isRemote),
              callbacks,
            });
          }
        }
      }
    }

    if (beastConstructs && !isRemote) {
      beastConstructs.damageSummonsInRadius(pos, radius, damage, owner, vfx, sound, callbacks);
    }
    if (!fighters || fighters.length === 0) return;

    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      if (!f || f.hp <= 0) continue;
      const fCenter = f.getCenterPosition();
      const diff = new THREE.Vector3().subVectors(fCenter, pos);
      const dist = diff.length();
      const isDirectStuckCheck = Boolean(params.stuckFighterId && f.id === params.stuckFighterId);
      if (!isDirectStuckCheck && dist > radius + 0.85) continue;

      const frac = THREE.MathUtils.clamp(dist / Math.max(0.1, radius), 0, 1);
      const pushDir = dist > 0.05 ? diff.clone().divideScalar(dist) : new THREE.Vector3(0, 1, 0);

      if (f === owner) {
        if (isUlt || selfDamage <= 0) continue;
        const selfMult = 1.0 - frac * 0.45;
        const finalSelfDmg = Math.max(1, Math.round(selfDamage * selfMult));

        // 提案A：ロケットジャンプ推進
        const rKb = pushDir.clone().multiplyScalar(rocketKb * (1.0 - frac * 0.35));
        rKb.y = Math.max(rKb.y, (isScatter ? 11.5 : 14.5) * (1.0 - frac * 0.30));

        if (f.receiveSelfBlastDamage) {
          f.receiveSelfBlastDamage(finalSelfDmg, rKb, fCenter, vfx, sound, callbacks);
        }
      } else {
        const isDirectStuckHit = Boolean(params.stuckFighterId && f.id === params.stuckFighterId);
        if (!isDirectStuckHit && dist > radius + 0.85) continue;

        const effFrac = isDirectStuckHit ? 0 : frac;
        let dmg;
        if (isDirectStuckHit) {
          dmg = damage;
        } else if (typeof damageEdge === 'number') {
          dmg = Math.round(THREE.MathUtils.lerp(damage, damageEdge, effFrac));
        } else {
          dmg = Math.max(4, Math.round(damage * (1.0 - effFrac * 0.42)));
        }

        if (isScatter) {
          const prev = this._recentScatterHit.get(f.id) || { t: -10, count: 0 };
          if (this._elapsed - prev.t < 0.18) {
            prev.count += 1;
            dmg = Math.max(3, Math.round(dmg * 0.6));
          } else {
            prev.t = this._elapsed;
            prev.count = 1;
          }
          this._recentScatterHit.set(f.id, prev);
        }

        const kbPushDir = dist > 0.05
          ? pushDir
          : new THREE.Vector3().subVectors(fCenter, owner ? owner.getCenterPosition() : pos).setY(0.35).normalize();
        const kb = kbPushDir.clone().multiplyScalar(knockback * (1.0 - effFrac * 0.35));
        kb.y = Math.max(kb.y, isUlt ? 15.0 : (isDirectStuckHit ? 8.5 : 6.5));

        f.receiveMagicDamage(owner, dmg, kb, fCenter, vfx, sound, callbacks, isUlt || dmg >= 28 || isDirectStuckHit, {
          skipOnlineHitEmit: Boolean(params.isRemote),
        });
      }
    }
  }

  update(dt, physics, stage, fighters, earthConstructs, vfx, sound, cameraPos = null, beastConstructs = null) {
    this._elapsed += dt;

    // 1. 時限付着爆弾（LMB / E）
    for (let i = this.stickyBombs.length - 1; i >= 0; i--) {
      const b = this.stickyBombs[i];
      if (b.destroyed) {
        this.stickyBombs.splice(i, 1);
        continue;
      }

      if (!b.stuck) {
        b.flightAge += dt;
        b.vel.y -= b.gravity * dt;
        const step = b.vel.clone().multiplyScalar(dt);
        const stepLen = step.length();
        const stepDir = stepLen > 1e-5 ? step.clone().divideScalar(stepLen) : new THREE.Vector3(0, -1, 0);

        let hitFighter = null;
        let hitPtOnSeg = b.pos;
        if (fighters && fighters.length > 0) {
          const nextPos = b.pos.clone().add(step);
          const segV = new THREE.Vector3().subVectors(nextPos, b.pos);
          const segLenSq = segV.lengthSq();
          for (let fi = 0; fi < fighters.length; fi++) {
            const f = fighters[fi];
            if (!f || f === b.owner || f.hp <= 0) continue;
            if (b.owner.team && b.owner.team !== 'solo' && f.team === b.owner.team) continue;
            const fc = f.getCenterPosition();
            // 移動線分（b.pos -> nextPos）と敵中心の最短距離で判定し、高速回避のすり抜けを防ぐ
            let projT = 0;
            if (segLenSq > 1e-6) {
              projT = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(fc, b.pos).dot(segV) / segLenSq, 0, 1);
            }
            const closestPt = b.pos.clone().addScaledVector(segV, projT);
            if (fc.distanceTo(closestPt) <= 1.18) {
              hitFighter = f;
              hitPtOnSeg = closestPt;
              break;
            }
          }
        }

        if (hitFighter) {
          b.pos.copy(hitPtOnSeg);
          b.stuck = true;
          b.stuckFighter = hitFighter;
          b.stuckFighterId = hitFighter.id || null;
          b.stuckOffset.subVectors(b.pos, hitFighter.getCenterPosition());
          if (b.stuckOffset.length() > 0.65) b.stuckOffset.setLength(0.65);
          b.ring.visible = true;
          if (b.themeRing) b.themeRing.visible = true;
          b.lockRing.visible = true;
          b.lockMat.opacity = 0.92;
          if (sound && sound.playBlastStick) sound.playBlastStick(true);
          if (vfx) {
            vfx.spawnShockRing(b.pos, new THREE.Vector3(0, 1, 0), 0xff2244, 0.2, 1.8, 0.25);
            vfx.spawnSparks(b.pos, 0xff2244, 10, 8, 0.11);
          }
        } else if (physics && stepLen > 1e-4) {
          const hit = physics.raycast(b.pos, stepDir, stepLen + 0.22);
          if (hit) {
            b.pos.copy(hit.point).addScaledVector(hit.normal, 0.18);
            b.stuck = true;
            b.stuckNormal.copy(hit.normal);
            b.ring.visible = true;
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), hit.normal);
            b.ring.quaternion.copy(q);
            if (b.themeRing) {
              b.themeRing.visible = true;
              b.themeRing.quaternion.copy(q);
            }
            if (sound && sound.playBlastStick) sound.playBlastStick(false);
            if (vfx) vfx.spawnSparks(b.pos, 0xfb923c, 6, 6, 0.10);
          } else {
            b.pos.add(step);
          }
        } else {
          b.pos.add(step);
        }

        b.trailTimer -= dt;
        if (b.trailTimer <= 0 && vfx) {
          b.trailTimer = 0.045;
          vfx.spawnSparks(b.pos, Math.random() < 0.35 ? b.accentHex : 0xfb923c, 1, 2.6, 0.09, -1.5);
        }
        b.core.rotation.x += dt * 7;
        b.shell.rotation.y += dt * 9;
        if (b.themeShell) b.themeShell.rotation.z -= dt * 6;

        if (b.pos.y < -26.0 || b.flightAge > 4.0) {
          this._disposeBomb(b);
          this.stickyBombs.splice(i, 1);
          continue;
        }
      } else {
        if (b.stuckFighter) {
          if (b.stuckFighter.hp <= 0) {
            b.stuckFighter = null;
          } else {
            b.pos.copy(b.stuckFighter.getCenterPosition()).add(b.stuckOffset);
            if (cameraPos) {
              b.ring.lookAt(cameraPos);
              b.lockRing.lookAt(cameraPos);
              if (b.themeRing) b.themeRing.lookAt(cameraPos);
            }
          }
        }

        b.fuseTimer -= dt;
        const prog = THREE.MathUtils.clamp(1.0 - b.fuseTimer / Math.max(0.01, b.maxFuse), 0, 1);

        const blinkFreq = 8.0 + prog * 34.0;
        const blink = Math.sin(this._elapsed * blinkFreq) * 0.5 + 0.5;
        b.coreMat.color.setHex(blink > 0.5 ? 0xffffff : (prog > 0.65 ? 0xff2222 : 0xfef08a));
        b.shellMat.color.setHex(prog > 0.65 ? 0xff1e00 : 0xf97316);
        const pulse = 1.0 + prog * 0.55 + blink * 0.25;
        b.core.scale.setScalar(pulse);
        b.shell.scale.setScalar(pulse * 1.15);
        b.shell.rotation.y += dt * (6 + prog * 18);

        const ringScale = THREE.MathUtils.lerp(b.radius * 0.42, 0.35, prog);
        b.ring.scale.setScalar(ringScale);
        b.ringMat.opacity = 0.35 + prog * 0.60;
        b.ringMat.color.setHex(prog > 0.70 ? 0xff2222 : (prog > 0.35 ? 0xfb923c : 0xfef08a));
        if (b.themeRing) {
          b.themeRing.scale.setScalar(ringScale * 1.14);
          b.themeRingMat.opacity = 0.18 + prog * 0.20;
        }
        if (b.themeShell) {
          b.themeShell.scale.setScalar(pulse * 1.48);
          b.themeShell.rotation.z -= dt * (5 + prog * 12);
        }

        if (b.lockRing.visible) {
          b.lockRing.scale.setScalar(1.15 + blink * 0.35);
          b.lockMat.opacity = 0.55 + blink * 0.40;
        }

        b.tickTimer -= dt;
        if (b.tickTimer <= 0) {
          b.tickTimer = THREE.MathUtils.lerp(0.18, 0.06, prog);
          if (sound && sound.playBlastTick) sound.playBlastTick(prog);
        }

        if (b.fuseTimer <= 0) {
          this._detonateArea(
            b.pos,
            b.owner,
            {
              projId: b.id,
              radius: b.radius,
              damage: b.damage,
              stuckFighterId: (b.stuckFighter && b.stuckFighter.hp > 0) ? b.stuckFighter.id : b.stuckFighterId,
              selfDamage: b.selfDamage,
              wallDamage: b.wallDamage,
              carveRadius: b.carveRadius,
              knockback: b.knockback,
              rocketKb: b.rocketKb,
              isUlt: false,
              isScatter: b.isScatter,
              isRemote: b.isRemote,
              seed: ((Math.floor(this._elapsed * 1000) + i * 37) >>> 0),
            },
            stage,
            physics,
            fighters,
            earthConstructs,
            vfx,
            sound,
            b.callbacks
          );
          this._disposeBomb(b);
          this.stickyBombs.splice(i, 1);
          continue;
        }
      }

      b.group.position.copy(b.pos);
    }

    // 2. RMB：加速爆裂弾
    for (let i = this.accelOrbs.length - 1; i >= 0; i--) {
      const o = this.accelOrbs[i];
      if (o.destroyed) {
        this.accelOrbs.splice(i, 1);
        continue;
      }

      o.age += dt;
      const igniteDelay = CONFIG.BLAST_ACCEL_IGNITE_DELAY || 0.35;
      if (o.age < igniteDelay) {
        // 発射直後は目の前でほぼ止まったようにじわじわ進み、力を溜める
        o.speed = CONFIG.BLAST_ACCEL_INIT_SPEED + (o.age / igniteDelay) * 3.5;
      } else {
        // 提案A：点火ブレイク！急加速へ切り替わる瞬間に衝撃波リング＋鋭い着火SE＋白熱スパーク放出
        if (!o.ignited) {
          o.ignited = true;
          if (vfx) {
            vfx.spawnShockRing(o.pos, o.dir, 0xfffbeb, 0.14, 1.45, 0.18);
            vfx.spawnShockRing(o.pos, o.dir, 0xf97316, 0.10, 1.95, 0.24);
            vfx.spawnShockRing(o.pos, o.dir, o.accentHex, 0.16, 2.25, 0.28, 0.36);
            vfx.spawnSparks(o.pos, 0xfffbeb, 10, 10.5, 0.11, 0);
            vfx.spawnSparks(o.pos, 0xfb923c, 8, 8.5, 0.12, 2);
            vfx.spawnSparks(o.pos, o.accentHex, 4, 9.0, 0.10, 0);
          }
          if (sound && sound.playBlastAccelIgnite) sound.playBlastAccelIgnite();
        }
        const t = o.age - igniteDelay;
        o.speed = Math.min(
          CONFIG.BLAST_ACCEL_MAX_SPEED,
          5.0 + 38.0 * t + CONFIG.BLAST_ACCEL_ACCEL * t * t
        );
      }
      const stepLen = o.speed * dt;
      let hitPos = null;

      if (fighters && fighters.length > 0) {
        for (let fi = 0; fi < fighters.length; fi++) {
          const f = fighters[fi];
          if (!f || f === o.owner || f.hp <= 0) continue;
          if (o.owner.team && o.owner.team !== 'solo' && f.team === o.owner.team) continue;
          const fc = f.getCenterPosition();
          if (fc.distanceTo(o.pos) <= 1.0 + stepLen * 0.35) {
            hitPos = o.pos.clone();
            break;
          }
        }
      }

      if (!hitPos && physics && stepLen > 1e-4) {
        const hit = physics.raycast(o.pos, o.dir, stepLen + 0.25);
        if (hit) {
          hitPos = hit.point.clone().addScaledVector(hit.normal, 0.15);
        }
      }

      if (!hitPos) {
        o.pos.addScaledVector(o.dir, stepLen);
        o.group.position.copy(o.pos);
        o.core.rotation.x += dt * 14;
        o.halo.rotation.y += dt * 16;
        const speedFrac = (o.speed - CONFIG.BLAST_ACCEL_INIT_SPEED) / Math.max(1, CONFIG.BLAST_ACCEL_MAX_SPEED - CONFIG.BLAST_ACCEL_INIT_SPEED);
        o.halo.scale.setScalar(1.0 + speedFrac * 0.65);
        if (o.themeHalo) {
          o.themeHalo.rotation.z -= dt * 12;
          o.themeHalo.scale.setScalar(1.42 + speedFrac * 0.85);
        }

        o.trailTimer -= dt;
        if (o.trailTimer <= 0 && vfx) {
          o.trailTimer = o.ignited ? 0.020 : 0.055;
          if (o.ignited) {
            vfx.spawnSparks(o.pos, 0xfffbeb, 2, 5.2, 0.10 + speedFrac * 0.05, 0);
            vfx.spawnSparks(o.pos, Math.random() < 0.35 ? o.accentHex : 0xfb923c, 1, 3.6, 0.11, -1.0);
          } else {
            vfx.spawnSparks(o.pos, 0xfef08a, 1, 1.8, 0.08, -0.5);
          }
        }

        if (o.age >= o.maxLife) {
          hitPos = o.pos.clone();
        }
      }

      if (hitPos) {
        this._detonateArea(
          hitPos,
          o.owner,
          {
            projId: o.id,
            radius: CONFIG.BLAST_ACCEL_RADIUS,
            damage: CONFIG.BLAST_ACCEL_DAMAGE,
            selfDamage: CONFIG.BLAST_ACCEL_SELF_DAMAGE,
            wallDamage: CONFIG.BLAST_ACCEL_WALL_DAMAGE,
            carveRadius: CONFIG.BLAST_ACCEL_CARVE_RADIUS,
            knockback: CONFIG.BLAST_ACCEL_KNOCKBACK,
            rocketKb: CONFIG.BLAST_ACCEL_KNOCKBACK,
            isUlt: false,
            isScatter: false,
            isRemote: o.isRemote,
            seed: ((Math.floor(this._elapsed * 1000) + i * 71) >>> 0),
          },
          stage,
          physics,
          fighters,
          earthConstructs,
          vfx,
          sound,
          o.callbacks,
          beastConstructs
        );
        this._disposeAccel(o);
        this.accelOrbs.splice(i, 1);
      }
    }

    // 3. Q（アルティメット）：4.0秒斜め収束レーザー＆多層魔法陣 → 360度球状極大爆発！
    for (let i = this.ultBeams.length - 1; i >= 0; i--) {
      const u = this.ultBeams[i];
      // リモート側（敵視点）は古い状態スナップショットの isBlastUltChanneling:false で即消滅しないよう、
      // 撃破・blast_detonate受信・持続完了まで確実にレーザー＆魔法陣を描画し続ける！
      const ownerDead = !u.owner || u.owner.hp <= 0;
      const localCancelled = !u.isRemote && !u.owner.isBlastUltChanneling;
      const remoteTimedOut = u.isRemote && u.elapsed >= u.duration + 0.65;
      if (u.destroyed || ownerDead || localCancelled || remoteTimedOut) {
        this._disposeUlt(u);
        this.ultBeams.splice(i, 1);
        continue;
      }

      u.elapsed += dt;
      const inhaleDur = 0.25;
      const growDur = Math.max(0.5, u.duration - inhaleDur);

      if (u.elapsed < growDur) {
        // フェーズ1（0.00s〜3.75s）：上空レーザー極太化＋足元＆軸沿い多層魔法陣が荘厳に展開
        const p = THREE.MathUtils.clamp(u.elapsed / growDur, 0, 1);
        const easeIn = p * p;

        const coreR = THREE.MathUtils.lerp(0.14, 2.25, easeIn) + Math.sin(this._elapsed * 42) * 0.07 * p;
        const outerR = THREE.MathUtils.lerp(0.32, 4.45, easeIn) + Math.cos(this._elapsed * 36) * 0.14 * p;
        u.coreBeam.scale.set(coreR, 1, coreR);
        u.outerBeam.scale.set(outerR, 1, outerR);
        if (u.themeBeam) {
          const themeR = outerR * 1.24;
          u.themeBeam.scale.set(themeR, 1, themeR);
          u.themeBeamMat.opacity = 0.16 + p * 0.18;
        }
        u.coreMat.opacity = 0.72 + p * 0.28;
        u.outerMat.opacity = 0.34 + p * 0.56;
        u.outerMat.color.setHex(p > 0.72 ? 0xfef08a : (p > 0.38 ? 0xf97316 : 0xef4444));

        const gScale = THREE.MathUtils.lerp(0.28, 1.55, 1 - Math.pow(1 - p, 2));
        u.groundCircle.group.scale.setScalar(gScale);
        u.groundCircle.outerRing.rotation.z += dt * (1.2 + p * 4.2);
        u.groundCircle.innerRing.rotation.z -= dt * (1.8 + p * 5.2);
        u.groundCircle.group.rotation.y += dt * (0.8 + p * 2.6);

        for (let ci = 0; ci < u.axisCircles.length; ci++) {
          const ac = u.axisCircles[ci];
          const localP = THREE.MathUtils.clamp((p - ac.delayFrac) / 0.35, 0, 1);
          const sRing = localP > 0 ? (0.15 + (1 - Math.pow(1 - localP, 3)) * 1.28) : 0.01;
          ac.mc.group.scale.setScalar(sRing);
          ac.mc.outerRing.rotation.z += dt * ac.spinDir * (2.2 + p * 6.0);
          ac.mc.innerRing.rotation.z -= dt * ac.spinDir * (3.0 + p * 7.0);
        }

        const auraS = 0.8 + p * 2.35 + Math.sin(this._elapsed * 28) * 0.15;
        u.auraSphere.scale.setScalar(auraS);
        u.auraMat.color.setHex(p > 0.7 ? 0xfffbeb : 0xfef08a);
        u.auraMat.opacity = 0.18 + p * 0.62;
        u.auraSphere.rotation.y += dt * 4.5;

        u.sparkTimer -= dt;
        if (u.sparkTimer <= 0 && vfx) {
          u.sparkTimer = Math.max(0.03, 0.12 - p * 0.08);
          const ang = Math.random() * Math.PI * 2;
          const rad = 3.0 + Math.random() * 7.0;
          const spPos = u.centerPos.clone().add(new THREE.Vector3(Math.cos(ang) * rad, (Math.random() - 0.3) * 5.0, Math.sin(ang) * rad));
          vfx.spawnSparks(spPos, p > 0.6 ? 0xfffbeb : 0xfb923c, 3, 7 + p * 11, 0.14, -4.0);
        }
      } else {
        // 提案A（フェーズ2：3.75s〜4.00s）：一瞬の静寂（全エネルギーが爆心の一点へギュッと吸い込み収縮！）
        if (!u.inhaleTriggered) {
          u.inhaleTriggered = true;
          if (sound && sound.playBlastUltInhale) sound.playBlastUltInhale();
        }
        const inP = THREE.MathUtils.clamp((u.elapsed - growDur) / inhaleDur, 0, 1);
        const shrink = Math.pow(Math.max(0, 1 - inP), 2.3);

        // レーザー＆全魔法陣が極小へ一気に収縮
        const coreR = Math.max(0.03, 2.25 * shrink);
        const outerR = Math.max(0.05, 4.45 * shrink);
        u.coreBeam.scale.set(coreR, 1, coreR);
        u.outerBeam.scale.set(outerR, 1, outerR);
        if (u.themeBeam) {
          const themeR = Math.max(0.06, outerR * 1.24);
          u.themeBeam.scale.set(themeR, 1, themeR);
          u.themeBeamMat.opacity = 0.30 * shrink;
        }
        u.coreMat.opacity = 0.95 * (0.25 + shrink * 0.75);
        u.outerMat.opacity = 0.85 * shrink;

        u.groundCircle.group.scale.setScalar(Math.max(0.02, 1.55 * shrink));
        u.groundCircle.group.rotation.y += dt * 14.0;
        for (let ci = 0; ci < u.axisCircles.length; ci++) {
          const ac = u.axisCircles[ci];
          ac.mc.group.scale.setScalar(Math.max(0.01, 1.28 * shrink));
          ac.mc.outerRing.rotation.z += dt * ac.spinDir * 18.0;
        }

        // 爆心の特異点だけが眩しく純白に凝縮し、次のフレームで極大爆轟！
        const singS = 0.25 + shrink * 2.8;
        u.auraSphere.scale.setScalar(singS);
        u.auraMat.color.setHex(0xffffff);
        u.auraMat.opacity = 0.96;
        u.auraSphere.rotation.y += dt * 16.0;
      }

      if (u.elapsed >= u.duration) {
        u.owner.isBlastUltChanneling = false;
        u.owner.blastUltTimer = 0;
        u.owner.blastUltProgress = 0;

        this._detonateArea(
          u.centerPos,
          u.owner,
          {
            projId: u.id,
            radius: CONFIG.BLAST_ULT_RADIUS,
            damage: CONFIG.BLAST_ULT_DAMAGE_CENTER,
            damageEdge: CONFIG.BLAST_ULT_DAMAGE_EDGE,
            selfDamage: 0,
            wallDamage: CONFIG.BLAST_ULT_WALL_DAMAGE,
            carveRadius: 3.8,
            knockback: CONFIG.BLAST_ULT_KNOCKBACK,
            isUlt: true,
            isScatter: false,
            isRemote: u.isRemote,
            seed: ((Math.floor(this._elapsed * 1000) + 999) >>> 0),
          },
          stage,
          physics,
          fighters,
          earthConstructs,
          vfx,
          sound,
          u.callbacks,
          beastConstructs
        );

        this._disposeUlt(u);
        this.ultBeams.splice(i, 1);
      }
    }
  }
}
