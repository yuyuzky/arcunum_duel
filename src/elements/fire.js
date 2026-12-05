import { CONFIG } from '../config.js';

/**
 * 新属性「炎（FIRE）」v40
 * コンセプト：重い後隙と高火力の炎キック・重力落下する爆炎突撃蹴り・紅蓮彗星飛行・高跳躍バックステップで戦う重量級格闘属性。
 */
export const FIRE_ELEMENT = {
  id: 'fire',
  name: '炎（FIRE）',
  shortName: '炎',
  badge: 'FIRE',
  description: '重い後隙と超高火力の炎二連蹴り、重力落下＆着地即停止の爆炎突撃蹴り、建物貫通の紅蓮彗星飛行、上空へ高く跳ぶバックステップを操る炎属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '烈火二連蹴り',
      description: '遅く重い後隙あり・超高火力＆空中浮遊（1段目:斜め蹴り上げ22ダメ / 2段目:足裏押し出し26ダメ＋強ノックバック）。',
      reach: CONFIG.FIRE_KICK_REACH,
      damage: CONFIG.FIRE_KICK_DAMAGE_2,
      cost: CONFIG.FIRE_KICK_COST,
      interval: CONFIG.FIRE_KICK_INTERVAL_1,
    },
    heavy: {
      key: 'RMB',
      name: '爆炎突撃蹴り',
      description: '重力落下する炎の飛び蹴り（12〜22m・22〜38ダメ／Q直後の強化時は26〜44ダメ・着地即停止＆壁破壊あり）。',
      range: CONFIG.FIRE_RUSH_MAX_DIST,
      damage: CONFIG.FIRE_RUSH_MAX_DAMAGE,
      cost: CONFIG.FIRE_RUSH_COST,
      cooldown: CONFIG.FIRE_RUSH_COOLDOWN,
    },
    special: {
      key: 'E',
      name: '紅蓮彗星飛行',
      description: '全身に炎を纏い高速自動飛行（2.6秒・建物貫通・壁沿い滑走）。敵直撃で48ダメ＆自分18ダメ（HP1残存・CD13秒）。',
      speed: CONFIG.FIRE_FLIGHT_SPEED,
      damage: CONFIG.FIRE_FLIGHT_DAMAGE,
      cost: CONFIG.FIRE_FLIGHT_COST,
      cooldown: CONFIG.FIRE_FLIGHT_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: '焔跳び',
      description: '上空へ大きく跳ぶ高跳躍バックステップ（約12.5m上昇）。2.5秒間、次のRMB突撃蹴り1発の火力を強化（CD 4.5秒）。',
      cooldown: CONFIG.FIRE_BACKSTEP_COOLDOWN,
      cost: CONFIG.FIRE_BACKSTEP_COST,
    },
  },
};
