import { CONFIG } from '../config.js';

/**
 * 新属性「雷（LIGHTNING）」v31
 * コンセプト：前後対称にビリビリとうねる雷の槍を投擲・ブーメラン回収・雷雲落雷・槍ガード・無限連投で操るテクニカル型。
 */
export const LIGHTNING_ELEMENT = {
  id: 'lightning',
  name: '雷（LIGHTNING）',
  shortName: '雷',
  badge: 'LIGHTNING',
  description: '高火力の雷槍投擲＆ブーメラン回収・独立ゲージ雷槍ガード・雷雲落雷・Q帯電麻痺コンボを操る雷撃属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '雷槍投擲/回収',
      description: '長押しホバー狙い→離して投擲(26ダメ・敵貫通して刺さる)。再押下でブーメラン回収(帰り18ダメ)。',
      speed: CONFIG.LIGHTNING_SPEAR_SPEED,
      damage: CONFIG.LIGHTNING_SPEAR_DAMAGE,
      cost: CONFIG.LIGHTNING_SPEAR_COST,
      interval: CONFIG.LIGHTNING_SPEAR_RECALL_CD,
    },
    heavy: {
      key: 'RMB',
      name: '雷槍ガード',
      description: '槍所持時のみ長押し展開(75%カット・空中浮遊可・独立3.0sゲージ/解除0.5s後回復開始)。',
      duration: CONFIG.LIGHTNING_GUARD_MAX_ENERGY,
      cost: 0,
    },
    special: {
      key: 'E',
      name: '雷雲落雷',
      description: '刺さった槍の頭上に雷雲を呼び広範囲落雷(半径5.8m・28ダメ)。落雷後に新槍が即生成。',
      radius: CONFIG.LIGHTNING_STRIKE_RADIUS,
      damage: CONFIG.LIGHTNING_STRIKE_DAMAGE,
      cost: CONFIG.LIGHTNING_STRIKE_COST,
      cooldown: CONFIG.LIGHTNING_STRIKE_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: '帯電装填',
      description: '次の1発を帯電強化(保持6.0s・発射後CT9.5s)。着弾周囲5.0mに放電(5ダメ)＆3.0秒麻痺(移動0.5倍・ダッシュ0.6倍)。',
      duration: CONFIG.LIGHTNING_BUFF_DURATION,
      cooldown: CONFIG.LIGHTNING_BUFF_COOLDOWN,
      cost: CONFIG.LIGHTNING_BUFF_COST,
    },
  },
};
