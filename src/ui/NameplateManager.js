import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { sanitizePlayerName } from '../net/firebaseConfig.js';

// 1P青 / 2P赤 / 3P緑 / 4P黄 のネームプレート枠カラー
const THEME_ACCENT_HEX = {
  blue: '#38bdf8',
  red: '#f87171',
  green: '#4ade80',
  yellow: '#facc15',
};
const PLAYER_ACCENT_HEX = ['#38bdf8', '#f87171', '#4ade80', '#facc15'];

function createNameplateTexture(nameText, accentHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const padX = 36;
  const padY = 22;
  const boxW = canvas.width - padX * 2;
  const boxH = canvas.height - padY * 2;
  const radius = 16;

  ctx.fillStyle = 'rgba(10, 16, 28, 0.78)';
  ctx.beginPath();
  ctx.roundRect(padX, padY, boxW, boxH, radius);
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 42px "Segoe UI", "Hiragino Kaku Gothic ProN", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 8;
  ctx.fillText(nameText, canvas.width / 2, padY + boxH / 2 + 1, boxW - 36);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class NameplateManager {
  constructor(scene) {
    this.scene = scene;
    this.entries = new Map();
  }

  _resolveAccentHex(fighter, index, localFighter) {
    if (fighter.team === 'A') return '#38bdf8';
    if (fighter.team === 'B') return '#f87171';
    if (fighter.theme && THEME_ACCENT_HEX[fighter.theme]) {
      return THEME_ACCENT_HEX[fighter.theme];
    }
    if (localFighter && fighter.id === localFighter.id) return '#38bdf8';
    return PLAYER_ACCENT_HEX[index % PLAYER_ACCENT_HEX.length];
  }

  _ensureSprite(fighter, accentHex) {
    const safeName = sanitizePlayerName(fighter.name, 'MAGE');
    const cacheKey = `${safeName}__${accentHex}`;
    let entry = this.entries.get(fighter.id);

    if (!entry) {
      const texture = createNameplateTexture(safeName, accentHex);
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0.92,
        depthTest: true,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.scale.set(2.3, 0.58, 1);
      this.scene.add(sprite);
      entry = { sprite, texture, cacheKey };
      this.entries.set(fighter.id, entry);
      return entry;
    }

    if (entry.cacheKey !== cacheKey) {
      entry.texture.dispose();
      const nextTex = createNameplateTexture(safeName, accentHex);
      entry.sprite.material.map = nextTex;
      entry.sprite.material.needsUpdate = true;
      entry.texture = nextTex;
      entry.cacheKey = cacheKey;
    }

    return entry;
  }

  update(fighters, camera, { hideLocal = true, localFighter = null, hideFighterId = null } = {}) {
    const activeIds = new Set();

    fighters.forEach((fighter, idx) => {
      if (!fighter || fighter.hp <= 0) return;
      if (hideLocal && localFighter && fighter.id === localFighter.id) return;
      if (hideFighterId && fighter.id === hideFighterId) return;
      // Qドロン透明中の敵プレイヤーは頭上ネームプレートも非表示にする（2v2味方は表示維持）
      const isSameTeamAlly = Boolean(
        localFighter && fighter.team && fighter.team !== 'solo' && fighter.team === localFighter.team
      );
      if (fighter.isStealthed && !isSameTeamAlly) return;
      if (fighter.tpMesh && fighter.tpMesh.root && !fighter.tpMesh.root.visible) return;

      activeIds.add(fighter.id);
      const accentHex = this._resolveAccentHex(fighter, idx, localFighter);
      const entry = this._ensureSprite(fighter, accentHex);

      entry.sprite.position.set(
        fighter.position.x,
        fighter.position.y + CONFIG.STAND_HEIGHT + CONFIG.NAMEPLATE_HEIGHT_OFFSET,
        fighter.position.z
      );

      const dist = camera.position.distanceTo(entry.sprite.position);
      if (dist > CONFIG.NAMEPLATE_MAX_DIST) {
        entry.sprite.visible = false;
        return;
      }

      entry.sprite.visible = true;
      const distFactor = THREE.MathUtils.clamp(dist / 24.0, 0.82, 1.45);
      entry.sprite.scale.set(2.25 * distFactor, 0.56 * distFactor, 1);

      const fadeStart = CONFIG.NAMEPLATE_MAX_DIST * 0.72;
      const fadeAlpha =
        dist <= fadeStart
          ? 0.94
          : THREE.MathUtils.lerp(0.94, 0.15, (dist - fadeStart) / (CONFIG.NAMEPLATE_MAX_DIST - fadeStart));
      entry.sprite.material.opacity = fadeAlpha;
    });

    for (const [id, entry] of this.entries.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.sprite);
        entry.texture.dispose();
        entry.sprite.material.dispose();
        this.entries.delete(id);
      }
    }
  }

  clear() {
    for (const entry of this.entries.values()) {
      this.scene.remove(entry.sprite);
      entry.texture.dispose();
      entry.sprite.material.dispose();
    }
    this.entries.clear();
  }
}
