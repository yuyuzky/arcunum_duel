import { CONFIG } from '../config.js';

/**
 * 新属性「闇（DARK）」v35
 * コンセプト：左手・闇のピストル＆右手・闇の大鎌の二刀流。
 * 手元追従ブラックホールで敵を引き寄せ、横広の鎌チャージ斬りやQ深淵解放の鎌三連撃で刈り取る。
 */
export const DARK_ELEMENT = {
  id: 'dark',
  name: '闇（DARK）',
  shortName: '闇',
  badge: 'DARK',
  description: '左手ピストル＆右手大鎌の二刀流。手元追従ブラックホールで敵を吸い寄せ、横広の鎌斬撃とQ深淵解放（鎌三連撃）で刈り取る闇属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '闇のピストル',
      description: '単発クリック専用・9発マガジン制の超高速小弾（155m/s・10ダメ・Rキーでリロード）。Q深淵解放中は鎌の三連撃へ変化し、終了時に自動フル装填。',
      speed: CONFIG.DARK_PISTOL_SPEED,
      damage: CONFIG.DARK_PISTOL_DAMAGE,
      cost: CONFIG.DARK_PISTOL_COST,
      interval: CONFIG.DARK_PISTOL_INTERVAL,
    },
    heavy: {
      key: 'RMB',
      name: '漆黒の薙ぎ払い',
      description: 'チャージ中浮遊あり。左から右へやや斜めに刈り払う横広鎌斬撃（リーチ6.8m・16〜28ダメ／覚醒時8.6m・最大36ダメ）。',
      reach: CONFIG.DARK_SCYTHE_REACH,
      damage: CONFIG.DARK_SCYTHE_MAX_DAMAGE,
      cost: CONFIG.DARK_SCYTHE_COST,
      cooldown: CONFIG.DARK_SCYTHE_COOLDOWN,
    },
    special: {
      key: 'E',
      name: '虚無の特異点',
      description: '左手前方にブラックホールを追従展開（1.9秒・攻撃性能なし・CD 16秒）。射程22m内の敵を鎌の間合いへ吸い寄せる。',
      range: CONFIG.DARK_BLACKHOLE_RANGE,
      duration: CONFIG.DARK_BLACKHOLE_DURATION,
      cost: CONFIG.DARK_BLACKHOLE_COST,
      cooldown: CONFIG.DARK_BLACKHOLE_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: '深淵解放',
      description: '4.0秒間大鎌を覚醒（再押しで任意解除可・終了後CD 12.5秒）。発動時6HP・覚醒中の鎌一振りごとにHP消費（LMB:3 / RMB:5）。HP1到達で強制終了（HP7以下は発動不可）。',
      duration: CONFIG.DARK_BUFF_DURATION,
      cooldown: CONFIG.DARK_BUFF_COOLDOWN,
      cost: CONFIG.DARK_BUFF_COST,
    },
  },
};
