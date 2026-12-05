import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG } from '../config.js';

export const QUALITY_PRESETS = {
  high: {
    id: 'high',
    label: '高 (HIGH)',
    maxPixelRatio: 2.0,
    shadows: true,
    shadowType: THREE.PCFSoftShadowMap,
    useBloom: true,
    bloomScale: 1.0,
    far: 660,
  },
  medium: {
    id: 'medium',
    label: '中 (MED)',
    maxPixelRatio: 1.0,
    shadows: true,
    shadowType: THREE.BasicShadowMap,
    useBloom: true,
    bloomScale: 0.5,
    far: 480,
  },
  low: {
    id: 'low',
    label: '低 (LOW)',
    maxPixelRatio: 0.75,
    shadows: false,
    shadowType: THREE.BasicShadowMap,
    useBloom: false,
    bloomScale: 0.5,
    far: 340,
  },
};

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.quality = 'high';
    this.useBloom = true;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      CONFIG.BASE_FOV,
      window.innerWidth / window.innerHeight,
      0.08,
      660
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.52,
      0.58,
      0.74
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    window.addEventListener('resize', () => this.onResize());
  }

  /**
   * 3段階画質プリセットをリロード不要でリアルタイム適用する
   * - high: v26と完全に同じ最高画質
   * - medium: PixelRatio 1.0・BasicShadow・半解像度Bloomで軽量化
   * - low: PixelRatio 0.75・影パス＆Bloom完全省略（直接描画）で内蔵GPU向け超軽量化
   */
  setQuality(level = 'high') {
    const preset = QUALITY_PRESETS[level] || QUALITY_PRESETS.high;
    this.quality = preset.id;
    this.useBloom = preset.useBloom;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio);

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);

    const prevShadowType = this.renderer.shadowMap.type;
    const prevShadowEnabled = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = preset.shadowType;
    if (prevShadowType !== preset.shadowType || prevShadowEnabled !== preset.shadows) {
      this.renderer.shadowMap.needsUpdate = true;
      this.scene.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => { if (m) m.needsUpdate = true; });
          } else {
            obj.material.needsUpdate = true;
          }
        }
      });
    }

    this.camera.far = preset.far;
    this.camera.updateProjectionMatrix();

    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    if (this.bloomPass && this.bloomPass.resolution) {
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(w * preset.bloomScale)),
        Math.max(1, Math.floor(h * preset.bloomScale))
      );
    }
  }

  onResize() {
    const preset = QUALITY_PRESETS[this.quality] || QUALITY_PRESETS.high;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    if (this.bloomPass && this.bloomPass.resolution) {
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(w * preset.bloomScale)),
        Math.max(1, Math.floor(h * preset.bloomScale))
      );
    }
  }

  render() {
    if (this.useBloom) {
      this.composer.render();
    } else {
      // 低画質時は EffectComposer / Bloom パスを完全に省略して直接描画
      this.renderer.render(this.scene, this.camera);
    }
  }
}
