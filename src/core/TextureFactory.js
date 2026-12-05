import * as THREE from 'three';

/**
 * Blockbench / ボクセルアート調のプロシージャル・ピクセルテクスチャ生成クラス
 * - カラーマップと同時にハイトマップから法線マップ(normalMap)＆粗さマップを自動生成し、
 *   壁や床のレンガ目地・石の凹凸にリアルな立体陰影を与える。
 */
export class TextureFactory {
  constructor() {
    this.cache = new Map();
  }

  /**
   * グレースケール高さ配列 (0..1) から接線空間の法線マップ CanvasTexture を生成
   */
  _buildNormalTextureFromHeight(heights, size, strength = 2.6) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const sample = (x, y) => {
      const wx = ((x % size) + size) % size;
      const wy = ((y % size) + size) % size;
      return heights[wy * size + wx];
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
        const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
        const nx = -dx;
        const ny = -dy;
        const nz = 1.0;
        const invLen = 1.0 / Math.hypot(nx, ny, nz);

        const idx = (y * size + x) * 4;
        data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  _makePBRVoxelMaterial(key, size, drawFn, options = {}) {
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }

    const {
      transparent = false,
      roughness = 0.76,
      metalness = 0.06,
      normalStrength = 2.6,
      normalScale = 1.0,
    } = options;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const heights = new Float32Array(size * size);
    heights.fill(0.5);

    const setHeight = (x, y, w, h, val) => {
      for (let yy = Math.max(0, y); yy < Math.min(size, y + h); yy++) {
        for (let xx = Math.max(0, x); xx < Math.min(size, x + w); xx++) {
          heights[yy * size + xx] = val;
        }
      }
    };

    drawFn(ctx, size, setHeight);

    const mapTex = new THREE.CanvasTexture(canvas);
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapTex.magFilter = THREE.NearestFilter;
    mapTex.minFilter = THREE.NearestFilter;
    mapTex.wrapS = THREE.RepeatWrapping;
    mapTex.wrapT = THREE.RepeatWrapping;

    const matParams = {
      map: mapTex,
      roughness,
      metalness,
      transparent,
      alphaTest: transparent ? 0.45 : 0,
      side: transparent ? THREE.DoubleSide : THREE.FrontSide,
    };

    if (!transparent && normalStrength > 0) {
      const normalTex = this._buildNormalTextureFromHeight(heights, size, normalStrength);
      matParams.normalMap = normalTex;
      matParams.normalScale = new THREE.Vector2(normalScale, normalScale);
    }

    const mat = new THREE.MeshStandardMaterial(matParams);
    this.cache.set(key, mat);
    return mat;
  }

  /**
   * 1枚目参考：目地彫り込み＋石目凹凸付きの白大理石フロアタイル（2m×2m基準）
   */
  getMarbleTileMaterial() {
    return this._makePBRVoxelMaterial('marbleTilePBR', 32, (ctx, s, setH) => {
      // 深く刻まれた目地枠
      ctx.fillStyle = '#8d9ba8';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.15);

      ctx.fillStyle = '#738190';
      ctx.fillRect(0, 0, s, 2);
      ctx.fillRect(0, 0, 2, s);
      setH(0, 0, s, 2, 0.05);
      setH(0, 0, 2, s, 0.05);

      // 一段高い大理石プレート
      ctx.fillStyle = '#e5ebf0';
      ctx.fillRect(2, 2, s - 4, s - 4);
      setH(2, 2, s - 4, s - 4, 0.72);

      // 内側の象嵌フレーム
      ctx.fillStyle = '#b4c0cc';
      ctx.fillRect(4, 4, s - 8, s - 8);
      setH(4, 4, s - 8, s - 8, 0.55);

      ctx.fillStyle = '#f5f7fa';
      ctx.fillRect(5, 5, s - 10, s - 10);
      setH(5, 5, s - 10, s - 10, 0.85);

      // 斜め幾何学模様と微細な石の凹凸
      ctx.fillStyle = '#d3dce5';
      for (let i = 6; i < s - 6; i += 3) {
        ctx.fillRect(i, i, 2, 2);
        ctx.fillRect(s - 2 - i, i, 2, 2);
        setH(i, i, 2, 2, 0.65);
        setH(s - 2 - i, i, 2, 2, 0.65);
      }

      // 四隅の装飾鋲
      const corners = [[5, 5], [s - 8, 5], [5, s - 8], [s - 8, s - 8]];
      corners.forEach(([cx, cy]) => {
        ctx.fillStyle = '#9aa8b6';
        ctx.fillRect(cx, cy, 3, 3);
        setH(cx, cy, 3, 3, 0.95);
      });
    }, { roughness: 0.68, normalStrength: 3.0, normalScale: 1.1 });
  }

  /**
   * 1・2枚目参考：深い目地とブロックごとの高低差を持つ神殿石積みレンガ（2m×2m基準）
   */
  getTempleBrickMaterial(warm = true) {
    const key = warm ? 'templeBrickWarmPBR' : 'templeBrickCoolPBR';
    return this._makePBRVoxelMaterial(key, 32, (ctx, s, setH) => {
      // 深く凹んだ目地
      ctx.fillStyle = warm ? '#6e6559' : '#586472';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.08);

      const palette = warm
        ? ['#dbcfb8', '#cfc1a8', '#e3d9c6', '#c3b499']
        : ['#bec8d2', '#aebac6', '#cad3dc', '#9ba7b4'];

      const rows = 4;
      const rowH = s / rows;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * 8;
        for (let b = -1; b < 3; b++) {
          const x = b * 16 + offset;
          const y = r * rowH;
          const hash = (r * 7 + b * 3 + 16) % 4;
          const col = palette[hash];
          const brickH = 0.62 + hash * 0.1; // レンガごとに微妙に飛び出し具合を変える

          ctx.fillStyle = col;
          ctx.fillRect(x + 1, y + 1, 14, rowH - 2);
          setH(x + 1, y + 1, 14, rowH - 2, brickH);

          // 面取りハイライト＆シャドウ
          ctx.fillStyle = 'rgba(255, 252, 244, 0.28)';
          ctx.fillRect(x + 1, y + 1, 14, 1);
          setH(x + 1, y + 1, 14, 1, brickH + 0.08);

          ctx.fillStyle = 'rgba(35, 30, 25, 0.24)';
          ctx.fillRect(x + 1, y + rowH - 2, 14, 1);
          setH(x + 1, y + rowH - 2, 14, 1, brickH - 0.12);

          // 表面の風化ピット（凹み穴）
          const px = x + 3 + ((r * 5 + b * 2 + 8) % 9);
          const py = y + 3 + (hash % 2);
          ctx.fillStyle = 'rgba(60, 52, 44, 0.28)';
          ctx.fillRect(px, py, 2, 2);
          setH(px, py, 2, 2, 0.35);
        }
      }
    }, { roughness: 0.82, normalStrength: 3.4, normalScale: 1.25 });
  }

  /**
   * 2枚目参考：深く彫り込まれた古代神殿のレリーフ石材
   */
  getCarvedStoneMaterial() {
    return this._makePBRVoxelMaterial('carvedStonePBR', 16, (ctx, s, setH) => {
      ctx.fillStyle = '#c4b8a2';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.85);

      ctx.fillStyle = '#7c7060';
      ctx.fillRect(2, 2, s - 4, s - 4);
      setH(2, 2, s - 4, s - 4, 0.25);

      ctx.fillStyle = '#dfd5c2';
      ctx.fillRect(3, 3, s - 6, s - 6);
      setH(3, 3, s - 6, s - 6, 0.78);

      ctx.fillStyle = '#6f6455';
      ctx.fillRect(5, 5, 6, 6);
      setH(5, 5, 6, 6, 0.2);

      ctx.fillStyle = '#d49b42';
      ctx.fillRect(6, 6, 4, 4);
      setH(6, 6, 4, 4, 0.95);
    }, { roughness: 0.72, metalness: 0.15, normalStrength: 3.2 });
  }

  getVineMaterial() {
    return this._makePBRVoxelMaterial('vinePBR', 16, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      const greens = ['#2ea043', '#46c453', '#1f7a34', '#74e05a'];
      const strands = [2, 6, 11, 14];
      strands.forEach((sx, idx) => {
        const len = 10 + ((idx * 3) % 6);
        for (let y = 0; y < len; y++) {
          ctx.fillStyle = greens[(y + idx) % greens.length];
          const wobble = ((y + idx) % 3 === 0) ? 1 : 0;
          ctx.fillRect(sx - wobble, y, 2, 1);
          if (y % 2 === 0 && sx + 1 < s) {
            ctx.fillStyle = greens[(y + idx + 1) % greens.length];
            ctx.fillRect(sx + 1, y, 1, 2);
          }
        }
      });
    }, { transparent: true, normalStrength: 0 });
  }

  getTapestryMaterial() {
    return this._makePBRVoxelMaterial('tapestryPBR', 16, (ctx, s, setH) => {
      ctx.fillStyle = '#86198f';
      ctx.fillRect(0, 0, 16, 16);
      setH(0, 0, 16, 16, 0.5);

      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(1, 0, 1, 15);
      ctx.fillRect(14, 0, 1, 15);
      ctx.fillRect(1, 14, 14, 1);
      setH(1, 0, 1, 15, 0.75);
      setH(14, 0, 1, 15, 0.75);

      ctx.fillStyle = '#fde047';
      ctx.fillRect(6, 4, 4, 4);
      ctx.fillRect(7, 2, 2, 8);
      ctx.fillRect(4, 5, 8, 2);
      setH(4, 2, 8, 8, 0.85);

      ctx.fillStyle = '#dc2626';
      ctx.fillRect(7, 5, 2, 2);
      ctx.fillStyle = '#fbbf24';
      for (let x = 2; x < 14; x += 2) {
        ctx.fillRect(x, 15, 1, 1);
      }
    }, { roughness: 0.85, normalStrength: 1.8 });
  }

  getWoodMaterial() {
    return this._makePBRVoxelMaterial('woodPBR', 16, (ctx, s, setH) => {
      ctx.fillStyle = '#6f472b';
      ctx.fillRect(0, 0, s, s);
      const shades = ['#7d5233', '#5c3a22', '#8a5d3b'];
      for (let y = 0; y < s; y++) {
        ctx.fillStyle = shades[y % shades.length];
        ctx.fillRect(0, y, s, 1);
        setH(0, y, s, 1, 0.45 + (y % 3) * 0.12);
      }
      ctx.fillStyle = '#4a2e1a';
      ctx.fillRect(0, 0, s, 1);
      ctx.fillRect(0, s - 1, s, 1);
      setH(0, 0, s, 1, 0.15);
      setH(0, s - 1, s, 1, 0.15);
    }, { roughness: 0.82, normalStrength: 2.2 });
  }

  getFoliageBlockMaterial() {
    return this._makePBRVoxelMaterial('foliageBlockPBR', 16, (ctx, s, setH) => {
      const cols = ['#2f8f3c', '#3ea848', '#246e30', '#58c44e'];
      for (let y = 0; y < s; y += 2) {
        for (let x = 0; x < s; x += 2) {
          const idx = (x * 3 + y * 5) % cols.length;
          ctx.fillStyle = cols[idx];
          ctx.fillRect(x, y, 2, 2);
          setH(x, y, 2, 2, 0.35 + idx * 0.2);
        }
      }
    }, { roughness: 0.85, normalStrength: 2.5 });
  }

  /**
   * 2枚目キャラクター参考：ライバル剣士のアニメ調ピクセル顔テクスチャ（前面用）
   * 漆黒髪前髪＋大きな赤紫〜鮮紅のアニメ瞳＋白いハイライト＋肌陰影
   */
  getRivalFaceMaterial() {
    return this._makePBRVoxelMaterial('rivalFaceTex', 16, (ctx) => {
      // ベース肌色＋頬・顎の陰影
      ctx.fillStyle = '#f8d3bd';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#eab79b';
      ctx.fillRect(0, 14, 16, 2);
      ctx.fillRect(0, 6, 1, 10);
      ctx.fillRect(15, 6, 1, 10);

      // 前髪シルエット（漆黒＋深紅のハイライト束）
      ctx.fillStyle = '#14131c';
      ctx.fillRect(0, 0, 16, 5);
      ctx.fillRect(0, 5, 2, 5);
      ctx.fillRect(14, 5, 2, 5);
      ctx.fillRect(6, 5, 3, 2);
      ctx.fillRect(11, 5, 2, 2);

      // 髪の艶ハイライト（赤紫〜クリムゾン）
      ctx.fillStyle = '#86198f';
      ctx.fillRect(3, 2, 2, 2);
      ctx.fillRect(10, 2, 3, 2);
      ctx.fillStyle = '#e879f9';
      ctx.fillRect(7, 4, 1, 2);

      // 左右の大きなアニメ瞳（各3x4ピクセル）
      // 左目 (x: 3..5, y: 8..11)
      ctx.fillStyle = '#450a0a'; // 上まつ毛・暗部
      ctx.fillRect(3, 8, 3, 1);
      ctx.fillStyle = '#d946ef'; // 紫電マゼンタ虹彩
      ctx.fillRect(3, 9, 3, 2);
      ctx.fillStyle = '#f0abfc'; // 紫電ハイライト
      ctx.fillRect(4, 11, 2, 1);
      ctx.fillStyle = '#ffffff'; // キャッチライト
      ctx.fillRect(3, 9, 1, 1);

      // 右目 (x: 10..12, y: 8..11)
      ctx.fillStyle = '#450a0a';
      ctx.fillRect(10, 8, 3, 1);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(10, 9, 3, 2);
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(11, 11, 2, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(10, 9, 1, 1);

      // 頬のわずかな血色と口元
      ctx.fillStyle = '#e59882';
      ctx.fillRect(2, 12, 2, 1);
      ctx.fillRect(12, 12, 2, 1);
      ctx.fillStyle = '#c97a68';
      ctx.fillRect(7, 13, 2, 1);
    }, { roughness: 0.65, normalStrength: 0 });
  }

  /**
   * 2枚目キャラクター参考：衣服・カーゴパンツの陰影ピクセルテクスチャ
   */
  getOutfitFabricMaterial(key, baseHex, darkHex, accentHex = null) {
    return this._makePBRVoxelMaterial(`outfit_${key}`, 16, (ctx, s, setH) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.5);

      // 布地の縫い目・シワ陰影
      ctx.fillStyle = darkHex;
      ctx.fillRect(0, 0, s, 1);
      ctx.fillRect(0, s - 2, s, 2);
      ctx.fillRect(3, 4, 4, 5);
      ctx.fillRect(9, 7, 4, 5);
      setH(3, 4, 4, 5, 0.35);
      setH(9, 7, 4, 5, 0.35);

      if (accentHex) {
        ctx.fillStyle = accentHex;
        ctx.fillRect(7, 0, 2, s);
        setH(7, 0, 2, s, 0.75);
      }
    }, { roughness: 0.78, normalStrength: 1.6 });
  }

  /**
   * 巨大な断崖絶壁・巨岩用のゴツゴツした岩肌PBRテクスチャ（法線マップ付き）
   */
  getCliffRockMaterial() {
    return this._makePBRVoxelMaterial('cliffRockPBR', 32, (ctx, s, setH) => {
      ctx.fillStyle = '#5c554c';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.25);

      const strata = ['#7d7366', '#6e6459', '#8a7f70', '#635b51', '#786e62'];
      for (let y = 0; y < s; y += 4) {
        const baseIdx = (y / 4) % strata.length;
        for (let x = 0; x < s; x += 4) {
          const hHash = (x * 7 + y * 13) % 5;
          ctx.fillStyle = strata[(baseIdx + hHash) % strata.length];
          ctx.fillRect(x, y, 4, 4);
          setH(x, y, 4, 4, 0.35 + hHash * 0.14);
        }
        // 地層の水平割れ目（強い陰影）
        ctx.fillStyle = 'rgba(28, 24, 20, 0.42)';
        ctx.fillRect(0, y + 3, s, 1);
        setH(0, y + 3, s, 1, 0.08);
      }

      // 岩肌の隙間にわずかな緑の苔
      ctx.fillStyle = '#487a3b';
      ctx.fillRect(4, 3, 6, 2);
      ctx.fillRect(20, 15, 7, 2);
      ctx.fillRect(10, 27, 5, 2);
      setH(4, 3, 6, 2, 0.72);
      setH(20, 15, 7, 2, 0.72);
    }, { roughness: 0.9, normalStrength: 3.8, normalScale: 1.35 });
  }

  /**
   * 崖の上・岩棚・自然地形の鮮やかな芝生・苔PBRテクスチャ
   */
  getGrassTopMaterial() {
    return this._makePBRVoxelMaterial('grassTopPBR', 32, (ctx, s, setH) => {
      const greens = ['#4ea843', '#5ec04d', '#3e8e38', '#6fd158', '#469b3e'];
      for (let y = 0; y < s; y += 2) {
        for (let x = 0; x < s; x += 2) {
          const idx = (x * 5 + y * 11 + (x ^ y)) % greens.length;
          ctx.fillStyle = greens[idx];
          ctx.fillRect(x, y, 2, 2);
          setH(x, y, 2, 2, 0.45 + idx * 0.11);
        }
      }
      // 小さな小石や花ドット
      ctx.fillStyle = '#d9d0bd';
      ctx.fillRect(6, 10, 2, 2);
      ctx.fillRect(22, 24, 2, 2);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(14, 6, 2, 2);
      ctx.fillRect(26, 14, 2, 2);
    }, { roughness: 0.88, normalStrength: 2.4, normalScale: 0.95 });
  }

  /**
   * 表層の床タイルが削り取られた後に露出する「下層の砕けた岩盤・土台」テクスチャ
   */
  getBedrockFloorMaterial() {
    return this._makePBRVoxelMaterial('bedrockFloorPBR', 32, (ctx, s, setH) => {
      ctx.fillStyle = '#47433f';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.2);

      const cols = ['#59534c', '#4d4843', '#645d55', '#3e3a36'];
      for (let y = 0; y < s; y += 4) {
        for (let x = 0; x < s; x += 4) {
          const idx = (x * 3 + y * 7) % cols.length;
          ctx.fillStyle = cols[idx];
          ctx.fillRect(x + 1, y + 1, 3, 3);
          setH(x + 1, y + 1, 3, 3, 0.3 + idx * 0.16);
        }
      }
      // 削れたひび割れライン
      ctx.fillStyle = '#292623';
      ctx.fillRect(0, 12, 18, 1);
      ctx.fillRect(17, 12, 1, 14);
      ctx.fillRect(18, 25, 14, 1);
      setH(0, 12, 18, 1, 0.05);
      setH(17, 12, 1, 14, 0.05);
    }, { roughness: 0.94, normalStrength: 3.6, normalScale: 1.3 });
  }


  /**
   * 霧峡の濡れた古代石積み（暗灰色＋霧の湿り気＋目地の深い苔）
   */
  getWetAncientStoneMaterial() {
    return this._makePBRVoxelMaterial('wetAncientStonePBR', 32, (ctx, s, setH) => {
      // 深く暗い目地
      ctx.fillStyle = '#252c2e';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.08);

      const stones = ['#4c5559', '#566064', '#434c50', '#5f696d'];
      const rows = 4;
      const rowH = s / rows;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * 8;
        for (let b = -1; b < 3; b++) {
          const x = b * 16 + off;
          const y = r * rowH;
          const hIdx = (r * 5 + b * 3 + 12) % stones.length;
          ctx.fillStyle = stones[hIdx];
          ctx.fillRect(x + 1, y + 1, 14, rowH - 2);
          setH(x + 1, y + 1, 14, rowH - 2, 0.62 + hIdx * 0.08);

          // 濡れた石角の淡い光沢ハイライト
          ctx.fillStyle = 'rgba(205, 224, 235, 0.18)';
          ctx.fillRect(x + 1, y + 1, 14, 1);
          setH(x + 1, y + 1, 14, 1, 0.88);

          // 風化した石の欠け
          ctx.fillStyle = 'rgba(18, 22, 24, 0.34)';
          ctx.fillRect(x + 3 + ((r * 7 + b * 4 + 16) % 9), y + 3, 2, 2);
          setH(x + 3 + ((r * 7 + b * 4 + 16) % 9), y + 3, 2, 2, 0.25);
        }
      }

      // 湿った深い緑の苔パッチ
      ctx.fillStyle = '#2f4d2d';
      ctx.fillRect(2, 0, 8, 2);
      ctx.fillRect(18, 15, 7, 2);
      ctx.fillStyle = '#3f6938';
      ctx.fillRect(4, 1, 5, 1);
      ctx.fillRect(19, 16, 5, 1);
      setH(2, 0, 8, 2, 0.78);
      setH(18, 15, 7, 2, 0.78);
    }, { roughness: 0.62, metalness: 0.12, normalStrength: 3.6, normalScale: 1.3 });
  }

  /**
   * 霧峡の神殿テラス・大階段・バルコニー用の苔むした古代石畳（表層削れタイル用）
   */
  getMossyTempleTileMaterial() {
    return this._makePBRVoxelMaterial('mossyTempleTilePBR', 32, (ctx, s, setH) => {
      // 苔の詰まった目地
      ctx.fillStyle = '#2b3d29';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.1);

      // 大判の風化スラブ石（4分割）
      const slabs = [
        [1, 1, 14, 14, '#5a6366'],
        [17, 1, 14, 14, '#50595c'],
        [1, 17, 14, 14, '#4e575b'],
        [17, 17, 14, 14, '#606a6d'],
      ];
      slabs.forEach(([x, y, w, h, col], i) => {
        ctx.fillStyle = col;
        ctx.fillRect(x, y, w, h);
        setH(x, y, w, h, 0.72 + (i % 2) * 0.08);

        ctx.fillStyle = 'rgba(210, 228, 238, 0.16)';
        ctx.fillRect(x, y, w, 1);
        ctx.fillRect(x, y, 1, h);

        // ひび割れ
        ctx.fillStyle = '#2d3336';
        ctx.fillRect(x + 4 + i * 2, y + 3, 1, 6);
        ctx.fillRect(x + 4 + i * 2, y + 8, 5, 1);
        setH(x + 4 + i * 2, y + 3, 1, 6, 0.2);
      });

      // 目地から這い出す濃い苔
      ctx.fillStyle = '#3b6135';
      ctx.fillRect(14, 4, 4, 6);
      ctx.fillRect(4, 15, 7, 3);
      ctx.fillRect(22, 15, 6, 3);
      ctx.fillStyle = '#4f7d43';
      ctx.fillRect(15, 5, 2, 4);
      ctx.fillRect(6, 16, 4, 2);
      setH(14, 4, 4, 6, 0.85);
    }, { roughness: 0.66, metalness: 0.1, normalStrength: 3.4, normalScale: 1.25 });
  }

  /**
   * 霧の渓谷の切り立った暗灰色断崖（縦の節理＋湿った岩肌＋深い苔）
   */
  getDarkCliffRockMaterial() {
    return this._makePBRVoxelMaterial('darkCliffRockPBR', 32, (ctx, s, setH) => {
      ctx.fillStyle = '#293136';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.2);

      const rocks = ['#3d474d', '#343d42', '#475258', '#2e363b', '#414b50'];
      for (let x = 0; x < s; x += 4) {
        for (let y = 0; y < s; y += 4) {
          const idx = (x * 5 + y * 11) % rocks.length;
          ctx.fillStyle = rocks[idx];
          ctx.fillRect(x, y, 4, 4);
          setH(x, y, 4, 4, 0.32 + idx * 0.14);
        }
        // 断崖らしい縦の割れ目
        if (x % 8 === 0) {
          ctx.fillStyle = 'rgba(12, 16, 18, 0.45)';
          ctx.fillRect(x, 0, 1, s);
          setH(x, 0, 1, s, 0.08);
        }
      }

      // 横の岩棚亀裂＆暗い苔
      ctx.fillStyle = 'rgba(15, 20, 22, 0.38)';
      ctx.fillRect(0, 11, s, 1);
      ctx.fillRect(0, 23, s, 1);
      ctx.fillStyle = '#2d4b2c';
      ctx.fillRect(2, 9, 10, 2);
      ctx.fillRect(16, 21, 11, 2);
      setH(2, 9, 10, 2, 0.72);
    }, { roughness: 0.86, normalStrength: 4.0, normalScale: 1.4 });
  }

  /**
   * 霧峡の深い苔・高地草地（崖上・岩棚上面用）
   */
  getDeepMossTopMaterial() {
    return this._makePBRVoxelMaterial('deepMossTopPBR', 32, (ctx, s, setH) => {
      const greens = ['#2c4a2b', '#385c34', '#243e24', '#446d3d', '#31522f'];
      for (let y = 0; y < s; y += 2) {
        for (let x = 0; x < s; x += 2) {
          const idx = (x * 7 + y * 9 + (x ^ y)) % greens.length;
          ctx.fillStyle = greens[idx];
          ctx.fillRect(x, y, 2, 2);
          setH(x, y, 2, 2, 0.4 + idx * 0.12);
        }
      }
      // 湿った小石
      ctx.fillStyle = '#5d686e';
      ctx.fillRect(6, 8, 3, 2);
      ctx.fillRect(20, 22, 3, 3);
      setH(6, 8, 3, 2, 0.85);
    }, { roughness: 0.88, normalStrength: 2.6, normalScale: 1.0 });
  }

  /**
   * 崖や崩れ壁に絡みつく太い古木の根テクスチャ（写真左下再現）
   */
  getAncientRootMaterial() {
    return this._makePBRVoxelMaterial('ancientRootPBR', 16, (ctx, s, setH) => {
      ctx.fillStyle = '#3d2c20';
      ctx.fillRect(0, 0, s, s);
      const barks = ['#4a3628', '#33241a', '#574030'];
      for (let x = 0; x < s; x++) {
        ctx.fillStyle = barks[x % barks.length];
        ctx.fillRect(x, 0, 1, s);
        setH(x, 0, 1, s, 0.4 + (x % 3) * 0.16);
      }
      ctx.fillStyle = '#2d4a2b';
      ctx.fillRect(0, 4, s, 2);
      setH(0, 4, s, 2, 0.78);
    }, { roughness: 0.9, normalStrength: 2.8 });
  }

  /**
   * 古代神殿の彫り込み柱・レリーフ石材（濡れた暗石バージョン）
   */
  getWetCarvedStoneMaterial() {
    return this._makePBRVoxelMaterial('wetCarvedStonePBR', 16, (ctx, s, setH) => {
      ctx.fillStyle = '#545f64';
      ctx.fillRect(0, 0, s, s);
      setH(0, 0, s, s, 0.85);

      ctx.fillStyle = '#2c3438';
      ctx.fillRect(2, 2, s - 4, s - 4);
      setH(2, 2, s - 4, s - 4, 0.22);

      ctx.fillStyle = '#626f75';
      ctx.fillRect(3, 3, s - 6, s - 6);
      setH(3, 3, s - 6, s - 6, 0.78);

      ctx.fillStyle = '#252d30';
      ctx.fillRect(5, 5, 6, 6);
      setH(5, 5, 6, 6, 0.18);

      // ほのかに青緑錆の浮いた古代装飾コア
      ctx.fillStyle = '#4e7a72';
      ctx.fillRect(6, 6, 4, 4);
      setH(6, 6, 4, 4, 0.92);
    }, { roughness: 0.65, metalness: 0.15, normalStrength: 3.4 });
  }

}

// =============================================================================
// 風属性専用：脱・固形物感＆高視認性のプロシージャル透過気流テクスチャ群（v26 高コントラスト版）
// （NormalBlending 彩度ベース層 × AdditiveBlending 発光層 × UV高速スクロール対応）
// =============================================================================
const _windTexCache = {
  streak: null,
  vortex: null,
  wisp: null,
};

function _makeSeededWindRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * 1. シームレス気流ストリーク（LMB疾風弾・RMB三日月風刃・手首気流リボン用）
 *    高密度・高コントラストの流れる風の筋で、明るい空や床の上でもハッキリ視認できる
 */
export function getWindStreakTexture() {
  if (_windTexCache.streak) return _windTexCache.streak;

  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // 空気の層をしっかり感じさせるソフトなベース霞（ベタ塗りにならないグラデーション）
  const baseGrad = ctx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0.0, 'rgba(255,255,255,0.14)');
  baseGrad.addColorStop(0.5, 'rgba(255,255,255,0.34)');
  baseGrad.addColorStop(1.0, 'rgba(255,255,255,0.14)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  const rnd = _makeSeededWindRand(202605);
  // 太めの柔らかな空気束（背景とのコントラスト確保）
  for (let i = 0; i < 20; i++) {
    const cx = rnd() * w;
    const cy = rnd() * h;
    const lineW = 6.0 + rnd() * 9.0;
    const lineLen = 70 + rnd() * 120;
    const alpha = 0.16 + rnd() * 0.22;
    const sway = (rnd() - 0.5) * 18;

    for (const dyWrap of [-h, 0, h]) {
      for (const dxWrap of [-w, 0, w]) {
        const x0 = cx + dxWrap;
        const y0 = cy + dyWrap;
        const y1 = y0 + lineLen;
        if (y1 < -24 || y0 > h + 24 || x0 < -34 || x0 > w + 34) continue;

        const g = ctx.createLinearGradient(x0, y0, x0 + sway, y1);
        g.addColorStop(0.0, 'rgba(255,255,255,0)');
        g.addColorStop(0.35, `rgba(240,255,250,${alpha.toFixed(3)})`);
        g.addColorStop(0.70, `rgba(220,255,245,${(alpha * 0.82).toFixed(3)})`);
        g.addColorStop(1.0, 'rgba(255,255,255,0)');

        ctx.strokeStyle = g;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(x0 + sway * 0.65, (y0 + y1) * 0.5, x0 + sway, y1);
        ctx.stroke();
      }
    }
  }

  // 高コントラストで鋭く流れる風の細筋（64本・タイリング継ぎ目ゼロ）
  for (let i = 0; i < 64; i++) {
    const cx = rnd() * w;
    const cy = rnd() * h;
    const lineW = 1.8 + rnd() * 3.8;
    const lineLen = 52 + rnd() * 120;
    const alpha = 0.34 + rnd() * 0.56;
    const sway = (rnd() - 0.5) * 14;

    for (const dyWrap of [-h, 0, h]) {
      for (const dxWrap of [-w, 0, w]) {
        const x0 = cx + dxWrap;
        const y0 = cy + dyWrap;
        const y1 = y0 + lineLen;
        if (y1 < -20 || y0 > h + 20 || x0 < -30 || x0 > w + 30) continue;

        const g = ctx.createLinearGradient(x0, y0, x0 + sway, y1);
        g.addColorStop(0.0, 'rgba(255,255,255,0)');
        g.addColorStop(0.24, `rgba(255,255,255,${alpha.toFixed(3)})`);
        g.addColorStop(0.76, `rgba(225,255,246,${(alpha * 0.82).toFixed(3)})`);
        g.addColorStop(1.0, 'rgba(255,255,255,0)');

        ctx.strokeStyle = g;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(x0 + sway * 0.65, (y0 + y1) * 0.5, x0 + sway, y1);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  _windTexCache.streak = tex;
  return tex;
}

/**
 * 2. シームレス螺旋渦テクスチャ（E竜巻・Q神速バフ上昇オーラ用）
 *    遠目や明るい空背景でも渦のうねりがくっきり視認できる高密度版
 */
export function getWindVortexTexture() {
  if (_windTexCache.vortex) return _windTexCache.vortex;

  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // 竜巻のシルエットが背景に埋もれないための柔らかな下地霞
  ctx.fillStyle = 'rgba(240,255,250,0.16)';
  ctx.fillRect(0, 0, w, h);

  const rnd = _makeSeededWindRand(987654);

  // 太めの螺旋気流ベール（24本）
  for (let i = 0; i < 24; i++) {
    const xStart = rnd() * w;
    const yStart = rnd() * h;
    const dx = 95 + rnd() * 95;
    const dy = -(38 + rnd() * 54);
    const width = 9 + rnd() * 14;
    const alpha = 0.20 + rnd() * 0.22;

    for (const wx of [-w, 0, w]) {
      for (const wy of [-h, 0, h]) {
        const sx = xStart + wx;
        const sy = yStart + wy;
        const g = ctx.createLinearGradient(sx, sy, sx + dx, sy + dy);
        g.addColorStop(0.0, 'rgba(255,255,255,0)');
        g.addColorStop(0.45, `rgba(225,255,245,${alpha.toFixed(3)})`);
        g.addColorStop(1.0, 'rgba(255,255,255,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + dx, sy + dy);
        ctx.stroke();
      }
    }
  }

  // シャープな高速螺旋気流の細筋（72本）
  for (let i = 0; i < 72; i++) {
    const xStart = rnd() * w;
    const yStart = rnd() * h;
    const dx = 70 + rnd() * 125;
    const dy = -(24 + rnd() * 50);
    const width = 1.6 + rnd() * 2.8;
    const alpha = 0.42 + rnd() * 0.54;

    for (const wx of [-w, 0, w]) {
      for (const wy of [-h, 0, h]) {
        const sx = xStart + wx;
        const sy = yStart + wy;
        const g = ctx.createLinearGradient(sx, sy, sx + dx, sy + dy);
        g.addColorStop(0.0, 'rgba(255,255,255,0)');
        g.addColorStop(0.28, `rgba(255,255,255,${alpha.toFixed(3)})`);
        g.addColorStop(0.76, `rgba(215,255,242,${(alpha * 0.80).toFixed(3)})`);
        g.addColorStop(1.0, 'rgba(255,255,255,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + dx, sy + dy);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  _windTexCache.vortex = tex;
  return tex;
}

/**
 * 3. 流線型ウィスプ粒子テクスチャ（提案A：spawnWindWisp 用・視認性強化版）
 *    中央の細長い筋がくっきり光り、周囲と前後端は完全に透明度0%へ溶け消える
 */
export function getWindWispTexture() {
  if (_windTexCache.wisp) return _windTexCache.wisp;

  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // 外側の柔らかな空気ハロー
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1.0, 0.42);
  const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 0.48);
  halo.addColorStop(0.0, 'rgba(255,255,255,0.96)');
  halo.addColorStop(0.42, 'rgba(225,255,245,0.62)');
  halo.addColorStop(0.78, 'rgba(185,255,235,0.22)');
  halo.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 中央を貫く鮮明な風切り芯線
  const core = ctx.createLinearGradient(5, h * 0.5, w - 5, h * 0.5);
  core.addColorStop(0.0, 'rgba(255,255,255,0)');
  core.addColorStop(0.30, 'rgba(255,255,255,0.98)');
  core.addColorStop(0.74, 'rgba(255,255,255,1.0)');
  core.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.strokeStyle = core;
  ctx.lineWidth = 6.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(5, h * 0.5);
  ctx.lineTo(w - 5, h * 0.5);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _windTexCache.wisp = tex;
  return tex;
}

/**
 * 全風テクスチャのUVを毎フレーム滑らかにスクロールさせる（メインループから1回呼ぶだけで全体が躍動）
 */
export function advanceWindTextures(dt) {
  if (_windTexCache.streak) {
    _windTexCache.streak.offset.y = (_windTexCache.streak.offset.y - dt * 3.8) % 1;
    _windTexCache.streak.offset.x = (_windTexCache.streak.offset.x + dt * 0.35) % 1;
  }
  if (_windTexCache.vortex) {
    _windTexCache.vortex.offset.x = (_windTexCache.vortex.offset.x - dt * 1.45) % 1;
    _windTexCache.vortex.offset.y = (_windTexCache.vortex.offset.y - dt * 1.15) % 1;
  }
}

// =============================================================================
// 氷属性専用：透明感・結晶ファセット・六角雪結晶・3D斬撃軌跡用プロシージャルテクスチャ群
// =============================================================================
const _iceTexCache = {
  slash: null,
  snowflake: null,
  crystal: null,
  hamon: null,
};

/**
 * 1. 氷刀3D斬撃アーク用テクスチャ（鋭い白銀刃先＋氷結晶の砕け散る亀裂筋）
 */
export function getIceSlashTexture() {
  if (_iceTexCache.slash) return _iceTexCache.slash;

  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // V=1（刃先外周）ほど明るくシャープ、V=0（内側尾）へ向かって透け消える氷のグラデーション
  const bodyGrad = ctx.createLinearGradient(0, 0, 0, h);
  bodyGrad.addColorStop(0.0, 'rgba(186,230,253,0.0)');
  bodyGrad.addColorStop(0.32, 'rgba(125,211,252,0.22)');
  bodyGrad.addColorStop(0.72, 'rgba(224,242,254,0.68)');
  bodyGrad.addColorStop(0.90, 'rgba(255,255,255,0.96)');
  bodyGrad.addColorStop(1.0, 'rgba(255,255,255,0.25)');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, w, h);

  // 結晶のファセット煌めき筋（斜めに走る鋭い光線）
  const rnd = _makeSeededWindRand(774123);
  for (let i = 0; i < 46; i++) {
    const x0 = rnd() * w;
    const y0 = h * (0.22 + rnd() * 0.72);
    const len = 34 + rnd() * 78;
    const dy = (rnd() - 0.5) * 26;
    const alpha = 0.25 + rnd() * 0.65;
    for (const wx of [-w, 0, w]) {
      const sx = x0 + wx;
      const g = ctx.createLinearGradient(sx, y0, sx + len, y0 + dy);
      g.addColorStop(0.0, 'rgba(255,255,255,0)');
      g.addColorStop(0.35, `rgba(255,255,255,${alpha.toFixed(3)})`);
      g.addColorStop(1.0, 'rgba(186,230,253,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.2 + rnd() * 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, y0);
      ctx.lineTo(sx + len, y0 + dy);
      ctx.stroke();
    }
  }

  // 散りばめた微細なダイヤモンドダスト閃光点
  for (let i = 0; i < 38; i++) {
    const px = rnd() * w;
    const py = h * (0.3 + rnd() * 0.66);
    const r = 1.5 + rnd() * 3.0;
    const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
    rg.addColorStop(0.0, 'rgba(255,255,255,0.95)');
    rg.addColorStop(0.5, 'rgba(186,230,253,0.45)');
    rg.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  _iceTexCache.slash = tex;
  return tex;
}

/**
 * 2. 六角雪結晶＆氷花スプライトテクスチャ（ドロン霧・斬撃・クナイ飛沫用）
 */
export function getIceSnowflakeTexture() {
  if (_iceTexCache.snowflake) return _iceTexCache.snowflake;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // 柔らかな氷光ハロー
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.46);
  halo.addColorStop(0.0, 'rgba(255,255,255,0.92)');
  halo.addColorStop(0.32, 'rgba(186,230,253,0.48)');
  halo.addColorStop(0.75, 'rgba(56,189,248,0.12)');
  halo.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
  ctx.fill();

  // 6方向の繊細な雪結晶アーム＆枝結晶
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(255,255,255,0.96)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -48);
    ctx.stroke();

    // 枝結晶（2段のV字）
    ctx.lineWidth = 2.2;
    for (const [yOff, bLen] of [[-22, 13], [-36, 10]]) {
      ctx.beginPath();
      ctx.moveTo(0, yOff);
      ctx.lineTo(-bLen * 0.72, yOff - bLen * 0.72);
      ctx.moveTo(0, yOff);
      ctx.lineTo(bLen * 0.72, yOff - bLen * 0.72);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 中心の六角コア宝石
  ctx.fillStyle = 'rgba(255,255,255,0.98)';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const px = Math.cos(a) * 9;
    const py = Math.sin(a) * 9;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  _iceTexCache.snowflake = tex;
  return tex;
}

/**
 * 3. 氷結晶の内部クラック＆光沢ファセット用テクスチャ（刀身・クナイ・氷鎖のキラキラ感演出）
 */
export function getIceCrystalTexture() {
  if (_iceTexCache.crystal) return _iceTexCache.crystal;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // 澄んだ氷河グラデーション下地
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0.0, '#d8f3ff');
  bg.addColorStop(0.45, '#93dbff');
  bg.addColorStop(0.8, '#e0f7ff');
  bg.addColorStop(1.0, '#bae6fd');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // 多面体ファセットの明暗ポリゴンを重ねて「透き通る氷塊の屈折感」を作る
  const rnd = _makeSeededWindRand(551982);
  for (let i = 0; i < 28; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 14 + rnd() * 28;
    const a0 = rnd() * Math.PI * 2;
    ctx.fillStyle = rnd() < 0.55
      ? `rgba(255,255,255,${(0.14 + rnd() * 0.24).toFixed(3)})`
      : `rgba(14,165,233,${(0.10 + rnd() * 0.16).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r);
    ctx.lineTo(x + Math.cos(a0 + 2.1) * r, y + Math.sin(a0 + 2.1) * r);
    ctx.lineTo(x + Math.cos(a0 + 4.2) * r, y + Math.sin(a0 + 4.2) * r);
    ctx.closePath();
    ctx.fill();
  }

  // 内部の鋭い氷のひび＆白い閃光エッジ
  ctx.strokeStyle = 'rgba(255,255,255,0.58)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 18; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const ang = rnd() * Math.PI * 2;
    const len = 18 + rnd() * 44;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _iceTexCache.crystal = tex;
  return tex;
}


/**
 * 4. 日本刀の波打つ「乱れ刃文（はもん）」発光テクスチャ（v30）
 *    U = 刀の根元(0)→切っ先(1)、V = 峰側(0)→刃先(1)
 *    白ベース＋透過アルファで描くことで、マテリアルの color（青/赤/緑/黄）がそのまま鮮やかに発光する
 */
export function getIceHamonTexture() {
  if (_iceTexCache.hamon) return _iceTexCache.hamon;

  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // 波打つ互の目・乱れ刃文の境界線 y(x) を算出（canvas上では y=0 が刃先側、y=h が峰側）
  const waveY = (x) => {
    const t = x / w;
    // 根元と切っ先はやや刃先側へ収束し、刀身全体で有機的にうねる波紋
    const baseDepth = h * (0.44 + 0.08 * Math.sin(t * Math.PI));
    const w1 = Math.sin(t * Math.PI * 15.0) * (h * 0.13);
    const w2 = Math.sin(t * Math.PI * 31.0 + 1.1) * (h * 0.065);
    const w3 = Math.cos(t * Math.PI * 7.0 - 0.5) * (h * 0.055);
    return Math.max(h * 0.14, Math.min(h * 0.78, baseDepth + w1 + w2 + w3));
  };

  // 1. 刃先〜刃文ライン内側を満たす柔らかな氷結晶グロー（匂口）
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  for (let x = w; x >= 0; x -= 2) {
    ctx.lineTo(x, waveY(x));
  }
  ctx.closePath();
  const fillGrad = ctx.createLinearGradient(0, 0, 0, h * 0.78);
  fillGrad.addColorStop(0.0, 'rgba(255,255,255,0.92)');
  fillGrad.addColorStop(0.45, 'rgba(255,255,255,0.62)');
  fillGrad.addColorStop(0.85, 'rgba(255,255,255,0.22)');
  fillGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = fillGrad;
  ctx.fill();
  ctx.restore();

  // 2. 刃文の輪郭（波打つ光の筋：太めボカシ＋極細ハイライト）
  const strokeWave = (lineW, alpha) => {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const y = waveY(x);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = lineW;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  };
  strokeWave(13.0, 0.34);
  strokeWave(6.5, 0.72);
  strokeWave(2.6, 1.0);

  // 3. 刃文の谷間にきらめく微細な氷晶の輝き（沸・にえ）
  const rnd = _makeSeededWindRand(883104);
  for (let i = 0; i < 65; i++) {
    const px = rnd() * w;
    const wy = waveY(px);
    const py = Math.max(4, wy - rnd() * (wy * 0.65));
    const r = 1.4 + rnd() * 3.2;
    const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
    rg.addColorStop(0.0, 'rgba(255,255,255,0.95)');
    rg.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  _iceTexCache.hamon = tex;
  return tex;
}

export function advanceIceTextures(dt) {
  if (_iceTexCache.slash) {
    _iceTexCache.slash.offset.x = (_iceTexCache.slash.offset.x - dt * 2.4) % 1;
  }
}
