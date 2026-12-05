/**
 * 魔法特化＆壁破壊＆ビームクラッシュ用のプロシージャル Web Audio エンジン
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.masterGain = null;
  }

  init() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _getOutputNode() {
    if (!this.ctx) return null;
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.masterGain;
  }

  _noiseBuffer(duration) {
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _playNoiseBurst(duration, cutoffFreq = 1200, gainPeak = 0.2, filterType = 'bandpass') {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(duration);

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, cutoffFreq * 0.25), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter).connect(gain).connect(out);
    src.start(now);
  }

  // 左クリック：速射魔力ボルト
  playMagicBolt(isPlayer = true) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const startF = isPlayer ? 920 + Math.random() * 140 : 680 + Math.random() * 100;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.11);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(this._getOutputNode());
    osc.start(now);
    osc.stop(now + 0.11);
  }

  // 右クリック：チャージ完了合図
  playChargeReady() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.04);
      g.gain.setValueAtTime(0.14, now + i * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.18);
      osc.connect(g).connect(this._getOutputNode());
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 0.2);
    });
  }

  // 右クリック解放：壁貫通・極太魔力レーザー砲
  playLaserBeam(chargeRatio = 1.0) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const dur = 0.28 + chargeRatio * 0.22;

    // 重低音砲撃コア
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(190 + chargeRatio * 90, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + dur);
    sg.gain.setValueAtTime(0.32 + chargeRatio * 0.16, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(sg).connect(this._getOutputNode());
    sub.start(now);
    sub.stop(now + dur);

    // 高周波エネルギー閃光
    const hi = this.ctx.createOscillator();
    const hg = this.ctx.createGain();
    hi.type = 'sine';
    hi.frequency.setValueAtTime(1400 + chargeRatio * 800, now);
    hi.frequency.exponentialRampToValueAtTime(320, now + dur * 0.8);
    hg.gain.setValueAtTime(0.2, now);
    hg.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.8);
    hi.connect(hg).connect(this._getOutputNode());
    hi.start(now);
    hi.stop(now + dur * 0.8);

    // 衝撃ノイズ
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, now);
    bp.frequency.exponentialRampToValueAtTime(180, now + dur);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp).connect(ng).connect(this._getOutputNode());
    src.start(now);
  }

  // 極太レーザー同士の相殺クラッシュ轟音（提案2）
  playBeamClash() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const dur = 0.65;

    // 空間震動ベース
    const bass = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    bass.type = 'sawtooth';
    bass.frequency.setValueAtTime(140, now);
    bass.frequency.exponentialRampToValueAtTime(28, now + dur);
    bg.gain.setValueAtTime(0.55, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    bass.connect(bg).connect(this._getOutputNode());
    bass.start(now);
    bass.stop(now + dur);

    // 金属的共鳴コード
    [1046, 1568, 2093, 2793].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.88, now + 0.55);
      g.gain.setValueAtTime(0.18 / (idx + 1), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(g).connect(this._getOutputNode());
      osc.start(now);
      osc.stop(now + 0.56);
    });

    const noise = this.ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(0.5);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.5);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.42, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    noise.connect(lp).connect(ng).connect(this._getOutputNode());
    noise.start(now);
  }

  // Eキー：追尾弾幕（連続展開音）
  playHomingVolley() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const t = now + i * 0.038;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620 + i * 110, t);
      osc.frequency.exponentialRampToValueAtTime(1280 + i * 80, t + 0.12);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(g).connect(this._getOutputNode());
      osc.start(t);
      osc.stop(t + 0.14);
    }
  }

  // 壁・柱の粉砕崩壊音
  playWallShatter() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const dur = 0.45;

    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.5, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(lp).connect(g).connect(this._getOutputNode());
    src.start(now);

    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(125, now);
    thud.frequency.exponentialRampToValueAtTime(32, now + 0.25);
    tg.gain.setValueAtTime(0.45, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    thud.connect(tg).connect(this._getOutputNode());
    thud.start(now);
    thud.stop(now + 0.26);
  }

  // 魔法被弾ヒット音
  playMagicHit(isHeavy = false) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isHeavy ? 260 : 200, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.15);
    g.gain.setValueAtTime(isHeavy ? 0.48 : 0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g).connect(this._getOutputNode());
    osc.start(now);
    osc.stop(now + 0.15);
  }

  // Qキー：ジャスト反射（クリスタル共鳴音）
  playParry() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const freqs = [1318, 1975, 2637, 3951];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.05, now + 0.42);
      gain.gain.setValueAtTime(0.2 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(gain).connect(this._getOutputNode());
      osc.start(now);
      osc.stop(now + 0.43);
    });
  }

  playGuardBlock() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.1);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g).connect(this._getOutputNode());
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playWallKick() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.1);
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(this._getOutputNode());
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playLand(intensity = 0.5) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.08);
    g.gain.setValueAtTime(Math.min(0.3, 0.1 + intensity * 0.2), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g).connect(this._getOutputNode());
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playStep() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.04);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 650;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    src.connect(lp).connect(g).connect(this._getOutputNode());
    src.start(now);
  }

  playAirDash() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.16);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(480, now);
    bp.frequency.exponentialRampToValueAtTime(1750, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(bp).connect(g).connect(this._getOutputNode());
    src.start(now);

    const chime = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(420, now);
    chime.frequency.exponentialRampToValueAtTime(920, now + 0.11);
    cg.gain.setValueAtTime(0.14, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    chime.connect(cg).connect(this._getOutputNode());
    chime.start(now);
    chime.stop(now + 0.12);
  }

  playRoundGong(isKO = false) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const freqs = isKO ? [261.6, 329.6, 392.0, 523.2] : [220, 330, 440];
    freqs.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.03);
      g.gain.setValueAtTime(0.16, now + i * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(g).connect(this._getOutputNode());
      osc.start(now + i * 0.03);
      osc.stop(now + 0.68);
    });
  }

  // 谷底の雲海から吹き上げる上昇気流（アップドラフト）轟音
  playUpdraft() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const dur = 0.72;

    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(220, now);
    bp.frequency.exponentialRampToValueAtTime(1480, now + dur * 0.75);
    bp.frequency.exponentialRampToValueAtTime(540, now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.45, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(bp).connect(g).connect(this._getOutputNode());
    src.start(now);

    const windTone = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    windTone.type = 'sine';
    windTone.frequency.setValueAtTime(140, now);
    windTone.frequency.exponentialRampToValueAtTime(520, now + 0.55);
    wg.gain.setValueAtTime(0.22, now);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    windTone.connect(wg).connect(this._getOutputNode());
    windTone.start(now);
    windTone.stop(now + 0.62);
  }


  // 倒壊した柱・石梁・大塊が地面へ叩きつけられた時のズシンとした重低音インパクト
  playHeavyImpact(volume = 1.0) {
    if (!this.ctx || volume <= 0.04) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(1.0, volume);

    // 地響きサブベース
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.38);
    sg.gain.setValueAtTime(0.55 * vol, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    sub.connect(sg).connect(this._getOutputNode());
    sub.start(now);
    sub.stop(now + 0.42);

    // 岩同士がぶつかる低域クラッシュノイズ
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.32);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    lp.frequency.exponentialRampToValueAtTime(90, now + 0.3);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.42 * vol, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    src.connect(lp).connect(ng).connect(this._getOutputNode());
    src.start(now);
  }


  // 空中二段ジャンプ（魔力で空気を蹴る澄んだ跳躍音）
  playDoubleJump() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.14);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g).connect(this._getOutputNode());
    osc.start(now);
    osc.stop(now + 0.16);

    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.09);
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 950;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.14, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(hp).connect(ng).connect(this._getOutputNode());
    src.start(now);
  }


  // 岩LMB：重い岩塊を投げる低音スウォッシュ
  playBoulderThrow() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
    this._playNoiseBurst(0.11, 420, 0.16);
  }

  // 岩RMB：岩拳突撃の発射＆剛腕ヒット音
  playRockRush(ratio = 0.7) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120 + ratio * 65, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.24);
    gain.gain.setValueAtTime(0.26 + ratio * 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
    this._playNoiseBurst(0.2, 680, 0.22);
  }

  // 岩Q：地面から岩壁が隆起する轟音
  playEarthWallRise() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(58, now);
    osc.frequency.exponentialRampToValueAtTime(132, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.34);
    gain.gain.setValueAtTime(0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.37);
    this._playNoiseBurst(0.28, 340, 0.3);
  }

  // 岩E：地割れ＆岩棘が走る音
  playQuakeSpike() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.28);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.31);
    this._playNoiseBurst(0.22, 520, 0.24);
  }

  // 岩Q/E 空中急降下の風切り音
  playSlamDive() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.25);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
    this._playNoiseBurst(0.18, 900, 0.16);
  }

  // 森LMB：軽快な弓弦の弾き音＋風切り音
  playBowShot(isTriple = false) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isTriple ? 440 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.11);
    gain.gain.setValueAtTime(isTriple ? 0.26 : 0.21, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
    this._playNoiseBurst(0.08, 2200, isTriple ? 0.14 : 0.1);
  }

  // 森RMB：強弓狙撃の鋭いリリース音＋高圧風切り
  playSnipeArrow(ratio = 1.0) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280 + ratio * 220, now);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.19);
    gain.gain.setValueAtTime(0.24 + ratio * 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
    this._playNoiseBurst(0.16, 2600, 0.22);
  }

  // 森E：毒矢発射＆毒霧スプラッシュ音
  playPoisonArrow() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.16);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
    this._playNoiseBurst(0.14, 1500, 0.16);
  }

  // 毒スリップダメージの微かな蝕み音
  playPoisonTick() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(130, now + 0.09);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  // 森Q：三連強化の凛とした自然共鳴音
  playForestBuff() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const st = now + idx * 0.035;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, st + 0.18);
      gain.gain.setValueAtTime(0.14, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.23);
    });
  }

  // 風LMB：高連射でも耳障りにならない軽快な風切り音
  playWindShot(isBoosted = false) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isBoosted ? 820 : 680, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.065);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.075);
    this._playNoiseBurst(0.055, isBoosted ? 3000 : 2500, 0.09);
  }

  // 風RMB：横広の三日月風刃を切り裂くシャープな風斬音
  playWindCutter(ratio = 0.8) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420 + ratio * 240, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.19);
    gain.gain.setValueAtTime(0.22 + ratio * 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
    this._playNoiseBurst(0.18, 2800, 0.2);
  }

  // 風E：竜巻発生の渦巻く旋風音
  playWindTornado() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.36);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.39);
    this._playNoiseBurst(0.32, 1400, 0.24);
  }

  // 風E：竜巻が敵の通常攻撃を弾き返した瞬間の高い風弾き音
  playWindDeflect() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(1240, now + 0.09);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  // 風Q：神速の追い風（ウィンドブースト）発動の上昇気流シンセ音
  playWindBuff() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const freqs = [440, 587.33, 880];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const st = now + idx * 0.03;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.32, st + 0.19);
      gain.gain.setValueAtTime(0.14, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.23);
    });
    this._playNoiseBurst(0.24, 3200, 0.15);
  }

  // 氷LMB：氷刀の鋭い斬撃音＋透き通る氷の鈴鳴り（3連コンボで音程上昇・不意打ち時は高共鳴）
  playIceSlash(comboStep = 1, isAmbush = false) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const pitchScale = comboStep === 3 ? 1.28 : (comboStep === 2 ? 1.12 : 1.0);
    // 刀の鋭い風切り
    this._playNoiseBurst(comboStep === 3 ? 0.16 : 0.11, 2800 * pitchScale, comboStep === 3 ? 0.24 : 0.18);
    // 澄んだ氷結晶の倍音チャイム
    const freqs = isAmbush ? [1046, 1568, 2093] : (comboStep === 3 ? [880, 1318] : [740 * pitchScale, 1180 * pitchScale]);
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const st = now + idx * 0.018;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, st + 0.14);
      gain.gain.setValueAtTime(isAmbush ? 0.16 : 0.11, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.17);
    });
  }

  // 氷の粉砕ヒット音（3段目＆クナイ命中＆フック着弾時のクリスタル破砕感）
  playIceShatter(isHeavy = false) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const notes = isHeavy ? [1760, 2349, 2793, 1318] : [1480, 2093];
    notes.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const st = now + idx * 0.014;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 0.6, st + 0.12);
      gain.gain.setValueAtTime(isHeavy ? 0.15 : 0.09, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.15);
    });
    this._playNoiseBurst(isHeavy ? 0.14 : 0.07, 4200, isHeavy ? 0.18 : 0.10);
  }

  // 氷RMB：クナイ投擲のキレのある手首スナップ＋冷気ホイッスル
  playIceKunai() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.075);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
    this._playNoiseBurst(0.06, 3600, 0.11);
  }

  // 氷E：氷鎖フックショット射出の鎖シュルル音
  playIceHookLaunch() {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.14);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
    this._playNoiseBurst(0.13, 3200, 0.16);
  }

  // 氷E：氷鎖が地形・敵へ突き刺さりピンと張った瞬間の結晶アンカー音
  playIceHookLatch(hitEnemy = false) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    const freqs = hitEnemy ? [660, 1320, 1980] : [587, 1174];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const st = now + idx * 0.015;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.18, st + 0.09);
      gain.gain.setValueAtTime(0.18, st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.13);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.14);
    });
    this._playNoiseBurst(0.09, 2600, 0.15);
  }

  // 氷Q：ドロン（氷霧隠れ）の「ポンッ！」煙玉＋透き通る氷霧音
  playIceDron(isEnter = true) {
    if (!this.enabled || !this.ctx || !this._getOutputNode()) return;
    const now = this.ctx.currentTime;
    // 軽やかな煙玉ポップ
    const pop = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(isEnter ? 320 : 220, now);
    pop.frequency.exponentialRampToValueAtTime(isEnter ? 95 : 420, now + 0.11);
    popGain.gain.setValueAtTime(0.24, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    pop.connect(popGain);
    popGain.connect(this.masterGain);
    pop.start(now);
    pop.stop(now + 0.13);

    // 氷の霧と煌めく結晶音
    this._playNoiseBurst(0.22, isEnter ? 2400 : 1800, 0.2);
    const chimes = isEnter ? [1318, 1760, 2637] : [987, 1318];
    chimes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const st = now + 0.02 + i * 0.03;
      osc.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.10, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.24);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.25);
    });
  }

  // 提案A：氷刀の居合抜刀音（鞘から一気に抜き放つ澄んだ金属氷の閃光音）
  playIceUnsheathe() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.14, 4600, 0.16, 'highpass');
    [1318, 1975, 2960].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const st = now + idx * 0.015;
      osc.frequency.setValueAtTime(f * 0.85, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.16, st + 0.12);
      gain.gain.setValueAtTime(0.13 / (idx * 0.4 + 1), st);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
      osc.connect(gain).connect(out);
      osc.start(st);
      osc.stop(st + 0.23);
    });
  }

  // 提案A：氷刀の納刀・鯉口音（シュッ→「チャキン！」と鞘へ収まるキレ音）
  playIceSheathe() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    // 鞘を滑る微かな擦過音
    this._playNoiseBurst(0.09, 2800, 0.08, 'bandpass');
    // 0.075秒後の「チャキン！」鯉口ロック音
    const clickAt = now + 0.075;
    [1660, 2490].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, clickAt);
      osc.frequency.exponentialRampToValueAtTime(f * 0.78, clickAt + 0.07);
      gain.gain.setValueAtTime(idx === 0 ? 0.14 : 0.09, clickAt);
      gain.gain.exponentialRampToValueAtTime(0.001, clickAt + 0.09);
      osc.connect(gain).connect(out);
      osc.start(clickAt);
      osc.stop(clickAt + 0.10);
    });
  }

  // 雷LMB：雷槍投擲（ビリッと空気を裂く高周波放電スナップ）
  playLightningThrow(isOvercharge = false) {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isOvercharge ? 1280 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.13);
    g.gain.setValueAtTime(isOvercharge ? 0.14 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.15);
    this._playNoiseBurst(0.11, isOvercharge ? 4800 : 3800, 0.18, 'highpass');
  }

  // 雷LMB：ブーメラン回収（吸い寄せ磁力＋上昇スパーク音）
  playLightningRecall() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(1420, now + 0.16);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.19);
    this._playNoiseBurst(0.10, 3200, 0.12, 'bandpass');
  }

  // 雷：槍突き刺さり＆電撃命中音
  playLightningHit(isReturn = false) {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const freqs = isReturn ? [1180, 1760, 2480] : [880, 1480];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const st = now + idx * 0.015;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, st + 0.11);
      g.gain.setValueAtTime(isReturn ? 0.14 : 0.11, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.12);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.13);
    });
    this._playNoiseBurst(0.09, 4400, isReturn ? 0.20 : 0.14, 'highpass');
  }

  // 雷E：雷雲招来のゴロゴロ予兆＆先行放電音
  playLightningCloudWarn() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    // 低い遠雷のうなり
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(52, now + 0.40);
    sg.gain.setValueAtTime(0.20, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    sub.connect(sg).connect(out);
    sub.start(now);
    sub.stop(now + 0.43);

    // ビリビリと高まる帯電音
    const hi = this.ctx.createOscillator();
    const hg = this.ctx.createGain();
    hi.type = 'square';
    hi.frequency.setValueAtTime(420, now);
    hi.frequency.exponentialRampToValueAtTime(1650, now + 0.38);
    hg.gain.setValueAtTime(0.06, now);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.40);
    hi.connect(hg).connect(out);
    hi.start(now);
    hi.stop(now + 0.41);
    this._playNoiseBurst(0.36, 950, 0.16, 'lowpass');
  }

  // 雷E：雷雲からの極太落雷轟音！
  playLightningStrike() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    // 凄まじい落雷ショック低音
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.58);
    sg.gain.setValueAtTime(0.48, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    sub.connect(sg).connect(out);
    sub.start(now);
    sub.stop(now + 0.64);

    // 鋭い稲妻クラック＋轟音ロール
    this._playNoiseBurst(0.14, 5200, 0.36, 'highpass');
    this._playNoiseBurst(0.55, 780, 0.38, 'lowpass');
  }

  // 雷RMB（提案B）：雷槍ガード成功時のバチッ！高圧スパーク弾き音
  playLightningGuardSpark() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    [980, 1560, 2340].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const st = now + idx * 0.012;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.24, st + 0.09);
      g.gain.setValueAtTime(0.15 / (idx * 0.3 + 1), st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.13);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.14);
    });
    this._playNoiseBurst(0.11, 4600, 0.24, 'bandpass');
  }

  // 雷Q：雷神覚醒（オーバーチャージ発動の帯電チャイム）
  playLightningBuff() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    [523, 784, 1046, 1568].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const st = now + i * 0.032;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.15, st + 0.18);
      g.gain.setValueAtTime(0.11, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.24);
    });
    this._playNoiseBurst(0.24, 3400, 0.18, 'highpass');
  }

  // 雷Q着弾：一周ビリビリ放電バースト音
  playLightningShockBurst() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    // 低域ショックパルス
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(195, now);
    sub.frequency.exponentialRampToValueAtTime(52, now + 0.24);
    sg.gain.setValueAtTime(0.24, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    sub.connect(sg).connect(out);
    sub.start(now);
    sub.stop(now + 0.28);

    // 連続ビリビリ高圧スパーク
    [1320, 1780, 940, 2240].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const st = now + idx * 0.036;
      osc.frequency.setValueAtTime(freq, st);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.42, st + 0.11);
      g.gain.setValueAtTime(0.11, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.13);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.14);
    });
    this._playNoiseBurst(0.32, 4200, 0.22, 'highpass');
  }

  // 提案A：麻痺を受けたプレイヤー本人の感電ビリビリSE
  playParalyzeZap() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      const st = now + i * 0.055;
      osc.frequency.setValueAtTime(980 + i * 240, st);
      osc.frequency.exponentialRampToValueAtTime(260, st + 0.05);
      g.gain.setValueAtTime(0.085, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.055);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.06);
    }
    this._playNoiseBurst(0.16, 4800, 0.14, 'highpass');
  }

  playDarkPistol(lowAmmo = false) {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.085);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.10);
    this._playNoiseBurst(0.065, 3200, 0.22, 'bandpass');

    // 提案A：残弾2発以下の金属的高音クリック警告音
    if (lowAmmo) {
      const wOsc = this.ctx.createOscillator();
      const wGain = this.ctx.createGain();
      wOsc.type = 'triangle';
      wOsc.frequency.setValueAtTime(1920, now + 0.015);
      wOsc.frequency.exponentialRampToValueAtTime(1280, now + 0.065);
      wGain.gain.setValueAtTime(0.12, now + 0.015);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
      wOsc.connect(wGain).connect(out);
      wOsc.start(now + 0.015);
      wOsc.stop(now + 0.078);
    }
  }

  // 闇ピストル：リロード開始音（マガジン解除＋闇エネルギー収束音）
  playDarkReloadStart() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.12);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.15);
    this._playNoiseBurst(0.09, 1800, 0.12, 'bandpass');
  }

  // 闇ピストル：リロード完了音（スライドガシャッ＋装填完了チャイム）
  playDarkReloadComplete() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    [520, 880].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx === 0 ? 'square' : 'triangle';
      const st = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 1.18, st + 0.07);
      g.gain.setValueAtTime(idx === 0 ? 0.10 : 0.13, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.10);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.11);
    });
    this._playNoiseBurst(0.055, 4200, 0.18, 'highpass');
  }

  playDarkScytheSlash(step = 1, isAwakened = false, isCharge = false) {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isAwakened ? 'sawtooth' : 'triangle';
    const baseF = isCharge ? 210 : (step === 3 ? 190 : 250 + step * 25);
    osc.frequency.setValueAtTime(baseF * (isAwakened ? 1.15 : 1.0), now);
    osc.frequency.exponentialRampToValueAtTime(52, now + (isCharge || step === 3 ? 0.28 : 0.20));
    g.gain.setValueAtTime(isAwakened ? 0.22 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isCharge || step === 3 ? 0.30 : 0.22));
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.32);
    this._playNoiseBurst(isCharge || step === 3 ? 0.22 : 0.15, isAwakened ? 2200 : 1700, isAwakened ? 0.26 : 0.19, 'bandpass');
  }

  playDarkBlackHole() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.48);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.58);
    this._playNoiseBurst(0.36, 480, 0.18, 'lowpass');
  }

  playDarkAwaken() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    [130.8, 185.0, 261.6, 369.99].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i < 2 ? 'sawtooth' : 'triangle';
      const st = now + i * 0.04;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 0.86, st + 0.38);
      g.gain.setValueAtTime(0.11, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.42);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.44);
    });
    this._playNoiseBurst(0.32, 950, 0.20, 'bandpass');
  }

  // 提案A：闇Q覚醒の命を削る専用SE（通常被弾と混同しない低い紫黒の鼓動・魂削り音）
  playDarkSoulDrain(isActivation = false) {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const beats = isActivation ? [0, 0.085] : [0];
    beats.forEach((offset, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const st = now + offset;
      const startFreq = isActivation ? (idx === 0 ? 84 : 68) : 76;
      osc.frequency.setValueAtTime(startFreq, st);
      osc.frequency.exponentialRampToValueAtTime(34, st + 0.14);
      g.gain.setValueAtTime(isActivation ? 0.22 : 0.17, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.16);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.17);
    });
    // 闇が吸い取る微かな高周波シマー
    const hiss = this.ctx.createOscillator();
    const hg = this.ctx.createGain();
    hiss.type = 'triangle';
    hiss.frequency.setValueAtTime(isActivation ? 340 : 290, now);
    hiss.frequency.exponentialRampToValueAtTime(140, now + 0.12);
    hg.gain.setValueAtTime(0.06, now);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    hiss.connect(hg).connect(out);
    hiss.start(now);
    hiss.stop(now + 0.14);
  }

  // 闇Q覚醒：再押しによる任意解除SE（深淵を収束させる降下音）
  playDarkAwakenCancel() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.exponentialRampToValueAtTime(98, now + 0.16);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.19);
    this._playNoiseBurst(0.10, 1200, 0.12, 'bandpass');
  }


  // 炎LMB：烈火二連蹴り（1段目：炎を裂く重い蹴り上げ / 2段目：腹に響く爆炎押し蹴り）
  playFireKick(step = 1) {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = step === 2 ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(step === 2 ? 175 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(step === 2 ? 44 : 68, now + (step === 2 ? 0.24 : 0.18));
    g.gain.setValueAtTime(step === 2 ? 0.24 : 0.19, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (step === 2 ? 0.27 : 0.20));
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.29);
    this._playNoiseBurst(step === 2 ? 0.20 : 0.14, step === 2 ? 900 : 1400, step === 2 ? 0.26 : 0.20, 'bandpass');
  }

  // 炎RMB：爆炎突撃蹴り発進音（ジェット着火＋重低音ブースト）
  playFireRush(ratio = 0.8) {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140 + ratio * 80, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.34);
    g.gain.setValueAtTime(0.22 + ratio * 0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.40);
    this._playNoiseBurst(0.28, 1200 + ratio * 600, 0.28, 'bandpass');
  }

  // 炎E：紅蓮彗星飛行（スーパーマンロケット点火の轟音）
  playFireFlightStart() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    [98, 146.8, 220].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const st = now + i * 0.025;
      osc.frequency.setValueAtTime(f, st);
      osc.frequency.exponentialRampToValueAtTime(f * 2.1, st + 0.26);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, st + 0.56);
      g.gain.setValueAtTime(0.14, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.60);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + 0.62);
    });
    this._playNoiseBurst(0.45, 780, 0.30, 'lowpass');
  }

  // 炎Q：焔跳びバックステップ（足元からの鋭い炎噴射音）
  playFireBackstep() {
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.16);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.20);
    this._playNoiseBurst(0.15, 1900, 0.22, 'bandpass');
  }

  // =========================================================================
  // 爆裂属性（BLAST）専用サウンド群
  // =========================================================================
  playBlastThrow(isScatter = false) {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isScatter ? 340 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + (isScatter ? 0.22 : 0.16));
    g.gain.setValueAtTime(isScatter ? 0.22 : 0.17, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isScatter ? 0.24 : 0.18));
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.26);
    this._playNoiseBurst(0.11, isScatter ? 1600 : 1200, isScatter ? 0.14 : 0.09);
  }

  playBlastStick(isOnFighter = false) {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isOnFighter ? 'square' : 'sine';
    osc.frequency.setValueAtTime(isOnFighter ? 880 : 420, now);
    osc.frequency.exponentialRampToValueAtTime(isOnFighter ? 1320 : 220, now + 0.09);
    g.gain.setValueAtTime(isOnFighter ? 0.18 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.12);
    if (isOnFighter) {
      const osc2 = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(1180, now + 0.09);
      osc2.frequency.exponentialRampToValueAtTime(1640, now + 0.18);
      g2.gain.setValueAtTime(0.16, now + 0.09);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
      osc2.connect(g2);
      g2.connect(out);
      osc2.start(now + 0.09);
      osc2.stop(now + 0.21);
    }
  }

  playBlastTick(progress = 0.5) {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = 520 + progress * 920;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, now + 0.05);
    g.gain.setValueAtTime(0.06 + progress * 0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playBlastAccelFire() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.34);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.40);
    this._playNoiseBurst(0.24, 2200, 0.14);
  }

  playBlastAccelIgnite() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();
    // ほぼ停止から一気に急加速へ切り替わる鋭い点火ブレイク音
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.14);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.19);
    this._playNoiseBurst(0.14, 3200, 0.22);
  }

  playBlastExplosion(scale = 1.0) {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();
    const s = Math.max(0.55, Math.min(2.2, scale));

    const sub = this.ctx.createOscillator();
    const gSub = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(130 * (1.1 - s * 0.12), now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.48 * s);
    gSub.gain.setValueAtTime(Math.min(0.45, 0.30 * s), now);
    gSub.gain.exponentialRampToValueAtTime(0.001, now + 0.54 * s);
    sub.connect(gSub);
    gSub.connect(out);
    sub.start(now);
    sub.stop(now + 0.56 * s);

    this._playNoiseBurst(0.42 * s, 950, Math.min(0.42, 0.28 * s));
    this._playNoiseBurst(0.16 * s, 2800, Math.min(0.30, 0.18 * s));
  }

  playBlastUltStart() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();

    const freqs = [220, 329.63, 440, 659.25];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * 0.85, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.45, now + 1.8);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.085, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 2.15);
    });
    this._playNoiseBurst(0.65, 1400, 0.16);
  }

  playBlastUltInhale() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();
    // 爆発直前0.25秒の吸い込み収縮音（高音→急降下無音で次の爆轟を際立たせるタメ演出）
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.21);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.23);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.24);
  }


  // =========================================================================
  // 野獣属性（BEAST）専用SE
  // =========================================================================
  playBirdSummon(speciesIdx = 0) {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.14, 1400, 0.14, 'bandpass');
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (speciesIdx % 3 === 0) {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1680, now);
      osc.frequency.exponentialRampToValueAtTime(1020, now + 0.16);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    } else if (speciesIdx % 3 === 1) {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(310, now + 0.14);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(580, now);
      osc.frequency.exponentialRampToValueAtTime(490, now + 0.19);
      g.gain.setValueAtTime(0.13, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    }
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  playSnakeWhip() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.28, 3600, 0.18, 'highpass');
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.34);
    g.gain.setValueAtTime(0.13, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  playSnakeBite() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.12, 2200, 0.22, 'bandpass');
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.11);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playWolfBark() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.22);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playBearRoar(isAttack = false) {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const dur = isAttack ? 0.32 : 0.52;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isAttack ? 155 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + dur);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.05);
    this._playNoiseBurst(dur * 0.85, 580, 0.20, 'lowpass');
  }

  playGorillaTransformRoar() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    [0.0, 0.11, 0.22].forEach((offset) => {
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(145, now + offset);
      thud.frequency.exponentialRampToValueAtTime(42, now + offset + 0.11);
      tg.gain.setValueAtTime(0.32, now + offset);
      tg.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
      thud.connect(tg).connect(out);
      thud.start(now + offset);
      thud.stop(now + offset + 0.13);
    });
    const roar = this.ctx.createOscillator();
    const rg = this.ctx.createGain();
    roar.type = 'sawtooth';
    roar.frequency.setValueAtTime(190, now + 0.08);
    roar.frequency.exponentialRampToValueAtTime(74, now + 0.68);
    rg.gain.setValueAtTime(0.01, now);
    rg.gain.linearRampToValueAtTime(0.30, now + 0.16);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    roar.connect(rg).connect(out);
    roar.start(now + 0.05);
    roar.stop(now + 0.75);
    this._playNoiseBurst(0.62, 680, 0.26, 'bandpass');
  }

  playGorillaPunch() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.19);
    g.gain.setValueAtTime(0.30, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.22);
    this._playNoiseBurst(0.16, 920, 0.22, 'lowpass');
  }

  // 提案B：巨大ゴリラ横薙ぎ払いの重低音風切りスウィープ音（ズゥゥン・フゥン！）
  playGorillaSwipe() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;

    // 1. 空気を大きく裂くバンドパスノイズの周波数スウィープ
    const dur = 0.36;
    const bufLen = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.65;
    bp.frequency.setValueAtTime(175, now);
    bp.frequency.exponentialRampToValueAtTime(640, now + 0.11);
    bp.frequency.exponentialRampToValueAtTime(115, now + dur);

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.01, now);
    ng.gain.linearRampToValueAtTime(0.34, now + 0.085);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp).connect(ng).connect(out);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    // 2. 巨腕の質量を感じさせる超低域うなり
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now + 0.02);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.30);
    sg.gain.setValueAtTime(0.01, now);
    sg.gain.linearRampToValueAtTime(0.28, now + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    sub.connect(sg).connect(out);
    sub.start(now);
    sub.stop(now + 0.34);
  }

  // 提案B：剛腕横薙ぎ払い着弾時の重打撃インパクトSE
  playGorillaSwipeHit() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    sg.gain.setValueAtTime(0.38, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    sub.connect(sg).connect(out);
    sub.start(now);
    sub.stop(now + 0.28);
    this._playNoiseBurst(0.18, 760, 0.28, 'lowpass');
  }

  playGorillaLeapSlam() {
    this.init();
    const out = this._getOutputNode();
    if (!this.enabled || !this.ctx || !out) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(130, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.52);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    sub.connect(g).connect(out);
    sub.start(now);
    sub.stop(now + 0.58);
    this._playNoiseBurst(0.42, 740, 0.30, 'lowpass');
  }

  playBlastUltDetonate() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const out = this._getOutputNode();

    const sub = this.ctx.createOscillator();
    const gSub = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(20, now + 1.45);
    gSub.gain.setValueAtTime(0.55, now);
    gSub.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
    sub.connect(gSub);
    gSub.connect(out);
    sub.start(now);
    sub.stop(now + 1.65);

    const rumble = this.ctx.createOscillator();
    const gR = this.ctx.createGain();
    rumble.type = 'sawtooth';
    rumble.frequency.setValueAtTime(72, now);
    rumble.frequency.exponentialRampToValueAtTime(18, now + 1.2);
    gR.gain.setValueAtTime(0.26, now);
    gR.gain.exponentialRampToValueAtTime(0.001, now + 1.3);
    rumble.connect(gR);
    gR.connect(out);
    rumble.start(now);
    rumble.stop(now + 1.35);

    this._playNoiseBurst(1.25, 780, 0.48);
    this._playNoiseBurst(0.55, 2600, 0.32);
  }

}
