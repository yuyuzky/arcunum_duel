import { CONFIG } from '../config.js';

/**
 * 新属性「風（WIND）」
 * コンセプト：火力と地形破壊性能は低めに抑える代わりに、超高速連射・横広の三日月風刃・
 * 敵通常攻撃をランダムに弾き返す竜巻・移動＆攻撃速度バフで戦場を駆け巡るスピード型。
 */
export const WIND_ELEMENT = {
  id: 'wind',
  name: '風（WIND）',
  shortName: '風',
  badge: 'WIND',
  description: '超連射疾風弾・横広三日月カッター・敵通常弾を弾く竜巻・移動＆攻撃速度バフのスピード属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '疾風弾',
      description: '低火力・低破壊力だが 0.11秒間隔で高速連射できる鋭い風の刃。',
      speed: CONFIG.WIND_SHOT_SPEED,
      damage: CONFIG.WIND_SHOT_DAMAGE,
      wallDamage: CONFIG.WIND_SHOT_WALL_DAMAGE,
      cost: CONFIG.WIND_SHOT_COST,
      interval: CONFIG.WIND_SHOT_INTERVAL,
    },
    heavy: {
      key: 'RMB',
      name: '三日月風刃',
      description: '長押しチャージで横方向へ大きく広がる弧状の風カッターを放つ（横幅最大6.4m）。',
      minSpeed: CONFIG.WIND_CUTTER_MIN_SPEED,
      maxSpeed: CONFIG.WIND_CUTTER_MAX_SPEED,
      minDamage: CONFIG.WIND_CUTTER_MIN_DAMAGE,
      maxDamage: CONFIG.WIND_CUTTER_MAX_DAMAGE,
      cost: CONFIG.WIND_CUTTER_COST,
      cooldown: CONFIG.WIND_CUTTER_COOLDOWN,
      chargeTime: CONFIG.WIND_CUTTER_CHARGE_TIME,
    },
    special: {
      key: 'E',
      name: '旋風発生',
      description: '前方へ進む竜巻を放ち、巻き込んだ敵の通常攻撃をランダムへ弾き返す（直撃10ダメ＋打ち上げ）。',
      speed: CONFIG.WIND_TORNADO_SPEED,
      duration: CONFIG.WIND_TORNADO_DURATION,
      damage: CONFIG.WIND_TORNADO_DAMAGE,
      cost: CONFIG.WIND_TORNADO_COST,
      cooldown: CONFIG.WIND_TORNADO_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: '神速の追い風',
      description: '4.0秒間、移動速度1.3倍・攻撃＆チャージ速度1.4倍・ダッシュ回復1.35倍（終了後CD 7.0秒）。',
      duration: CONFIG.WIND_BUFF_DURATION,
      cooldown: CONFIG.WIND_BUFF_COOLDOWN,
      cost: CONFIG.WIND_BUFF_COST,
    },
  },
};
