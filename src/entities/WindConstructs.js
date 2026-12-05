import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { getThemeColors } from './FighterVisuals.js';
import { getWindVortexTexture, getWindStreakTexture } from '../core/TextureFactory.js';

function isSameTeam(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(a.team && a.team !== 'solo' && a.team === b.team);
}

// オンライン全端末で完全に一致する決定論的疑似乱数（0〜1）
function seededUnit(seedA, seedB, salt) {
  let x = ((seedA | 0) ^ Math.imul((seedB | 0) + 1, 2654435761) ^ Math.imul(salt, 2246822519)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 2246822507) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 3266489909) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

/**
 * 脱・固形物感＆高視認性の極薄漏斗シェル：
 * 頂点カラーに RGBA 4成分（RGB=1.0, A=fade）を使用することで、
 * NormalBlending でも端が黒ずまず、明るい空・白雲を背にしてもくっきり溶け出す渦を表現する
 */
function buildSoftWindFunnelGeometry(rBottom, rTop, height, radialSegs = 22, heightSegs = 12, wobbleAmp = 0.08) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    const y = v * height;
    const curve = Math.pow(v, 0.78);
    const baseR = THREE.MathUtils.lerp(rBottom, rTop, curve);
    const wobbleX = Math.sin(v * Math.PI * 2.0) * wobbleAmp;
    const wobbleZ = Math.cos(v * Math.PI * 2.0) * wobbleAmp;

    // 上端・下端をアルファ 0% へ滑らかに溶かしつつ胴体中腹の視認性をしっかり残す
    const edgeFade = Math.sin(v * Math.PI);
    const alpha = Math.pow(Math.max(0, edgeFade), 0.52);

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const ang = u * Math.PI * 2;
      positions.push(
        Math.cos(ang) * baseR + wobbleX,
        y,
        Math.sin(ang) * baseR + wobbleZ
      );
      uvs.push(u * 2.0, v * 1.6);
      colors.push(1.0, 1.0, 1.0, alpha);
    }
  }

  const rowLen = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * rowLen + ix;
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
 * 竜巻の外周を螺旋状に駆け上がる極薄気流リボン帯（RGBA 4成分で両端・上下縁すべて透明フェード）
 */
function buildHelicalWindRibbonGeometry(rBottom, rTop, height, turns = 2.2, ribbonHalfH = 0.34, segs = 38) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = t * Math.PI * 2 * turns;
    const rad = THREE.MathUtils.lerp(rBottom, rTop, Math.pow(t, 0.8));
    const cy = 0.18 + t * (height - 0.36);
    const endFade = Math.sin(t * Math.PI);
    const midA = Math.pow(Math.max(0, endFade), 0.52);

    const cx = Math.cos(ang) * rad;
    const cz = Math.sin(ang) * rad;
    const halfH = ribbonHalfH * (0.58 + endFade * 0.65);

    const offsets = [-halfH, 0, halfH];
    const rowAlpha = [0, midA, 0];
    const rowU = [0, 0.5, 1];
    for (let r = 0; r < 3; r++) {
      positions.push(cx, cy + offsets[r], cz);
      uvs.push(rowU[r], t * 3.0);
      colors.push(1.0, 1.0, 1.0, rowAlpha[r]);
    }
  }

  for (let i = 0; i < segs; i++) {
    const b0 = i * 3;
    const b1 = (i + 1) * 3;
    indices.push(b0, b1, b0 + 1, b0 + 1, b1, b1 + 1);
    indices.push(b0 + 1, b1 + 1, b0 + 2, b0 + 2, b1 + 1, b1 + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

// 共有ジオメトリ（全竜巻で使い回して軽量化）
const H_TOR = CONFIG.WIND_TORNADO_HEIGHT;
const R_TOR = CONFIG.WIND_TORNADO_RADIUS;
const TOR_INNER_FUNNEL_GEO = buildSoftWindFunnelGeometry(R_TOR * 0.18, R_TOR * 0.60, H_TOR, 20, 10, 0.10);
const TOR_MID_FUNNEL_GEO   = buildSoftWindFunnelGeometry(R_TOR * 0.36, R_TOR * 0.94, H_TOR * 0.97, 22, 12, 0.14);
const TOR_OUTER_FUNNEL_GEO = buildSoftWindFunnelGeometry(R_TOR * 0.56, R_TOR * 1.18, H_TOR * 0.94, 24, 10, 0.18);
const TOR_RIBBON_A_GEO     = buildHelicalWindRibbonGeometry(R_TOR * 0.36, R_TOR * 1.04, H_TOR * 0.96, 2.4, 0.42, 38);
const TOR_RIBBON_B_GEO     = buildHelicalWindRibbonGeometry(R_TOR * 0.50, R_TOR * 1.18, H_TOR * 0.92, 2.0, 0.36, 34);
const TOR_RIBBON_C_GEO     = buildHelicalWindRibbonGeometry(R_TOR * 0.28, R_TOR * 0.88, H_TOR * 0.90, 2.7, 0.32, 34);

const TORNADO_BASE_OPACITIES = [0.76, 0.68, 0.54, 0.84, 0.74, 0.68];

function buildTornadoVisual(theme) {
  const cols = getThemeColors(theme);
  const vortexTex = getWindVortexTexture();
  const streakTex = getWindStreakTexture();
  const root = new THREE.Group();
  const materials = [];

  // 1. 中心コア漏斗：NormalBlending の濃い深色ベース気流（明るい空や霧の中でも輪郭がくっきり立つ）
  const innerMat = new THREE.MeshBasicMaterial({
    color: cols.deep,
    map: vortexTex,
    vertexColors: true,
    transparent: true,
    opacity: TORNADO_BASE_OPACITIES[0],
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const innerFunnel = new THREE.Mesh(TOR_INNER_FUNNEL_GEO, innerMat);
  root.add(innerFunnel);
  materials.push(innerMat);

  // 2. 中層メイン漏斗：NormalBlending の鮮やかな自機色気流（敵味方の識別も即座に可能）
  const midMat = new THREE.MeshBasicMaterial({
    color: cols.mid,
    map: vortexTex,
    vertexColors: true,
    transparent: true,
    opacity: TORNADO_BASE_OPACITIES[1],
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const midFunnel = new THREE.Mesh(TOR_MID_FUNNEL_GEO, midMat);
  midFunnel.rotation.y = 1.4;
  root.add(midFunnel);
  materials.push(midMat);

  // 3. 外層ハイライト漏斗：AdditiveBlending で疾走する白翠の空気の輝きを上乗せ
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xa7f3d0,
    map: vortexTex,
    vertexColors: true,
    transparent: true,
    opacity: TORNADO_BASE_OPACITIES[2],
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const outerFunnel = new THREE.Mesh(TOR_OUTER_FUNNEL_GEO, outerMat);
  outerFunnel.rotation.y = 3.1;
  root.add(outerFunnel);
  materials.push(outerMat);

  // 4. 外周を駆け上がる極薄の螺旋風リボン帯（3本・高輝度＆彩度ミックス）
  const ribMatA = new THREE.MeshBasicMaterial({
    color: cols.core,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: TORNADO_BASE_OPACITIES[3],
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ribA = new THREE.Mesh(TOR_RIBBON_A_GEO, ribMatA);
  root.add(ribA);
  materials.push(ribMatA);

  const ribMatB = new THREE.MeshBasicMaterial({
    color: 0x6ee7b7,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: TORNADO_BASE_OPACITIES[4],
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ribB = new THREE.Mesh(TOR_RIBBON_B_GEO, ribMatB);
  ribB.rotation.y = (Math.PI * 2) / 3;
  root.add(ribB);
  materials.push(ribMatB);

  const ribMatC = new THREE.MeshBasicMaterial({
    color: cols.mid,
    map: streakTex,
    vertexColors: true,
    transparent: true,
    opacity: TORNADO_BASE_OPACITIES[5],
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const ribC = new THREE.Mesh(TOR_RIBBON_C_GEO, ribMatC);
  ribC.rotation.y = (Math.PI * 4) / 3;
  root.add(ribC);
  materials.push(ribMatC);

  return { root, innerFunnel, midFunnel, outerFunnel, ribA, ribB, ribC, materials };
}

export class WindConstructManager {
  constructor(scene) {
    this.scene = scene;
    /** @type {Array<object>} */
    this.tornadoes = [];
    this._seq = 1;
  }

  clear() {
    for (let i = this.tornadoes.length - 1; i >= 0; i--) {
      this._disposeTornado(this.tornadoes[i]);
    }
    this.tornadoes.length = 0;
  }

  _disposeTornado(tor) {
    if (!tor) return;
    tor.destroyed = true;
    if (tor.root) this.scene.remove(tor.root);
    if (tor.materials) {
      for (let i = 0; i < tor.materials.length; i++) tor.materials[i].dispose();
      tor.materials.length = 0;
    }
  }

  /**
   * 竜巻が弾き返す対象かどうかを判定：
   * - 敵チームの「通常攻撃（LMB）」のみ対象（蒼穹LMB・岩LMB・森LMB・風LMB）
   * - 味方・自分の弾、チャージ技、Eスキルは対象外
   */
  _isEnemyNormalAttack(tornado, proj) {
    if (!proj || !proj.owner) return false;
    if (isSameTeam(tornado.owner, proj.owner)) return false;
    if (proj.kind === 'bolt') return true;
    if (proj.kind === 'boulder') return true;
    if (proj.kind === 'wind_shot') return true;
    if (proj.kind === 'arrow' && proj.arrowMode === 'quick') return true;
    return false;
  }

  /**
   * Eキー：前方へ前進する大型気流竜巻を生成
   */
  spawnTornado(owner, origin, forwardDir, physics, vfx, sound, callbacks, opts = {}) {
    const fwd = new THREE.Vector3(forwardDir.x, 0, forwardDir.z);
    if (fwd.lengthSq() < 0.001) fwd.set(0, 0, -1);
    fwd.normalize();

    const seed = opts.seed || Math.floor(Math.random() * 999999) + 1;
    const tornadoId = opts.tornadoId || `tor_${owner ? owner.id : 'u'}_${this._seq++}_${seed}`;
    const theme = owner?.theme || 'blue';
    const cols = getThemeColors(theme);

    const spawnPos = origin.clone().addScaledVector(fwd, 2.2);
    if (physics) {
      const groundY = physics.getSurfaceHeightUnder(spawnPos.x, origin.y + 1.8, spawnPos.z);
      if (groundY > origin.y - 3.2 && groundY < origin.y + 1.6) {
        spawnPos.y = groundY;
      }
    }

    const vis = buildTornadoVisual(theme);
    vis.root.position.copy(spawnPos);
    vis.root.scale.set(0.25, 0.25, 0.25);
    this.scene.add(vis.root);

    const tornado = {
      tornadoId,
      owner,
      theme,
      seed,
      pos: spawnPos,
      dir: fwd,
      radius: CONFIG.WIND_TORNADO_RADIUS,
      height: CONFIG.WIND_TORNADO_HEIGHT,
      speed: CONFIG.WIND_TORNADO_SPEED,
      age: 0,
      maxLife: CONFIG.WIND_TORNADO_DURATION,
      wispTimer: 0,
      hitFighterIds: new Set(),
      destroyed: false,
      ...vis,
    };
    this.tornadoes.push(tornado);

    if (vfx) {
      if (vfx.spawnWindSwirl) {
        vfx.spawnWindSwirl(spawnPos.clone().add(new THREE.Vector3(0, 0.8, 0)), new THREE.Vector3(0, 1, 0), cols.mid, 8, 1.35);
      }
      vfx.spawnShockRing(spawnPos.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Vector3(0, 1, 0), cols.mid, 0.4, 3.2, 0.24);
    }
    if (sound) sound.playWindTornado();

    if (!opts.isRemote && callbacks && callbacks.onWindTornadoSpawn) {
      callbacks.onWindTornadoSpawn({
        tornadoId,
        ox: Number(origin.x.toFixed(3)),
        oy: Number(origin.y.toFixed(3)),
        oz: Number(origin.z.toFixed(3)),
        dx: Number(fwd.x.toFixed(4)),
        dz: Number(fwd.z.toFixed(4)),
        seed,
      });
    }

    return tornado;
  }

  update(dt, physics, fighters, projectiles, vfx, sound, callbacks) {
    const projList = projectiles && Array.isArray(projectiles.projectiles) ? projectiles.projectiles : [];

    for (let i = this.tornadoes.length - 1; i >= 0; i--) {
      const tor = this.tornadoes[i];
      if (tor.destroyed) {
        this.tornadoes.splice(i, 1);
        continue;
      }

      tor.age += dt;
      const step = tor.speed * dt;
      const nextX = tor.pos.x + tor.dir.x * step;
      const nextZ = tor.pos.z + tor.dir.z * step;
      let hitWall = false;

      if (physics) {
        const wallCheck = physics.raycast(
          new THREE.Vector3(tor.pos.x, tor.pos.y + 1.5, tor.pos.z),
          tor.dir,
          step + tor.radius * 0.55
        );
        if (wallCheck && wallCheck.distance <= step + tor.radius * 0.5) {
          hitWall = true;
        } else {
          const groundY = physics.getSurfaceHeightUnder(nextX, tor.pos.y + 2.2, nextZ);
          if (groundY > tor.pos.y - 2.2 && groundY < tor.pos.y + 2.2) {
            tor.pos.y = THREE.MathUtils.lerp(tor.pos.y, groundY, Math.min(1, 12 * dt));
          }
        }
      }

      if (hitWall || tor.age >= tor.maxLife) {
        if (vfx) {
          const cols = getThemeColors(tor.theme);
          if (vfx.spawnWindSwirl) {
            vfx.spawnWindSwirl(tor.pos.clone().add(new THREE.Vector3(0, 2.0, 0)), new THREE.Vector3(0, 1, 0), cols.mid, 10, 1.5);
          }
        }
        this._disposeTornado(tor);
        this.tornadoes.splice(i, 1);
        continue;
      }

      tor.pos.x = nextX;
      tor.pos.z = nextZ;
      tor.root.position.copy(tor.pos);

      const fadeIn = Math.min(1, tor.age / 0.18);
      const remain = tor.maxLife - tor.age;
      const fadeOut = remain < 0.42 ? Math.max(0.02, remain / 0.42) : 1.0;
      const sc = fadeIn * (0.78 + 0.22 * fadeOut);
      tor.root.scale.set(sc, fadeIn, sc);

      // 多層の渦漏斗＆螺旋リボン3本を異なる速度で高速回転
      tor.innerFunnel.rotation.y += dt * 9.8;
      tor.midFunnel.rotation.y += dt * 6.8;
      tor.outerFunnel.rotation.y += dt * 4.5;
      tor.ribA.rotation.y += dt * 8.6;
      tor.ribB.rotation.y += dt * 6.2;
      if (tor.ribC) tor.ribC.rotation.y += dt * 7.4;

      if (tor.materials) {
        for (let m = 0; m < tor.materials.length; m++) {
          tor.materials[m].opacity = (TORNADO_BASE_OPACITIES[m] || 0.65) * fadeIn * fadeOut;
        }
      }

      // 竜巻の周囲から高視認性の流線型風ウィスプが螺旋上昇する演出
      if (vfx && vfx.spawnWindWisp) {
        tor.wispTimer -= dt;
        if (tor.wispTimer <= 0) {
          tor.wispTimer = 0.038;
          const cols = getThemeColors(tor.theme);
          const ang = Math.random() * Math.PI * 2;
          const hFrac = Math.random() * 0.86;
          const rad = THREE.MathUtils.lerp(tor.radius * 0.42, tor.radius * 1.15, hFrac);
          const wPos = new THREE.Vector3(
            tor.pos.x + Math.cos(ang) * rad,
            tor.pos.y + 0.32 + hFrac * (tor.height - 0.55),
            tor.pos.z + Math.sin(ang) * rad
          );
          const tangentDir = new THREE.Vector3(-Math.sin(ang), 0.72, Math.cos(ang)).normalize();
          const useNormal = Math.random() < 0.42;
          vfx.spawnWindWisp(wPos, tangentDir, useNormal ? cols.mid : (Math.random() < 0.5 ? 0xd1fae5 : cols.core), {
            length: 1.55 + Math.random() * 1.15,
            width: 0.20 + Math.random() * 0.14,
            speed: 9.0 + Math.random() * 4.8,
            life: 0.24 + Math.random() * 0.12,
            jitter: 0.16,
            opacity: (useNormal ? 0.82 : 0.88) * fadeOut,
            gravity: -2.0,
            normalBlend: useNormal,
          });
        }
      }

      // 1. 敵の通常攻撃のみランダム方向へ弾き返す（決定論的シードでオンライン完全一致！）
      for (let pi = 0; pi < projList.length; pi++) {
        const p = projList[pi];
        if (!this._isEnemyNormalAttack(tor, p)) continue;
        if (!p.deflectedByTornadoIds) p.deflectedByTornadoIds = new Set();
        if (p.deflectedByTornadoIds.has(tor.tornadoId)) continue;

        const px = p.mesh.position.x - tor.pos.x;
        const pz = p.mesh.position.z - tor.pos.z;
        const py = p.mesh.position.y - tor.pos.y;
        const effRad = tor.radius + 0.55;
        if (px * px + pz * pz <= effRad * effRad && py >= -0.6 && py <= tor.height + 0.6) {
          p.deflectedByTornadoIds.add(tor.tornadoId);

          const rAz = seededUnit(tor.seed, p.seed || (pi + 1), 11);
          const rEl = seededUnit(tor.seed, p.seed || (pi + 1), 29);
          const yawAng = rAz * Math.PI * 2;
          const elev = (rEl - 0.32) * 1.15;
          const cosE = Math.cos(elev);
          const newDir = new THREE.Vector3(
            Math.cos(yawAng) * cosE,
            Math.sin(elev),
            Math.sin(yawAng) * cosE
          ).normalize();

          const spd = Math.max(24, p.velocity.length());
          p.velocity.copy(newDir.multiplyScalar(spd));
          p.target = null;
          p.mesh.lookAt(p.mesh.position.clone().add(p.velocity));

          if (vfx) {
            if (vfx.spawnWindSwirl) vfx.spawnWindSwirl(p.mesh.position, newDir, 0x6ee7b7, 5, 0.95);
            vfx.spawnShockRing(p.mesh.position, newDir, 0xa7f3d0, 0.16, 1.4, 0.16);
          }
          if (sound) sound.playWindDeflect();
        }
      }

      // 2. 敵ファイターへの直接接触判定：10ダメ＋上空へ巻き上げ（1竜巻につき1回限り）
      if (fighters && fighters.length > 0) {
        for (let fi = 0; fi < fighters.length; fi++) {
          const target = fighters[fi];
          if (!target || target.hp <= 0 || isSameTeam(tor.owner, target)) continue;
          if (tor.hitFighterIds.has(target.id)) continue;

          const dx = target.position.x - tor.pos.x;
          const dz = target.position.z - tor.pos.z;
          const dy = target.position.y - tor.pos.y;
          const hitR = tor.radius + CONFIG.FIGHTER_RADIUS * 0.6;
          if (dx * dx + dz * dz <= hitR * hitR && dy >= -1.2 && dy <= tor.height + 0.5) {
            tor.hitFighterIds.add(target.id);
            const outVec = new THREE.Vector3(dx, 0, dz);
            if (outVec.lengthSq() < 0.01) outVec.copy(tor.dir);
            else outVec.normalize();

            const push = outVec.multiplyScalar(6.5);
            push.y = CONFIG.WIND_TORNADO_LIFT_VY;
            target.receiveMagicDamage(
              tor.owner,
              CONFIG.WIND_TORNADO_DAMAGE,
              push,
              target.getCenterPosition(),
              vfx,
              sound,
              callbacks,
              true
            );
            if (vfx && vfx.spawnWindSwirl) {
              vfx.spawnWindSwirl(target.getCenterPosition(), new THREE.Vector3(0, 1, 0), 0x6ee7b7, 8, 1.25);
            }
          }
        }
      }
    }
  }
}
