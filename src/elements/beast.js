import { CONFIG } from '../config.js';

/**
 * 新属性「野獣（BEAST）」v61
 * コンセプト：鳥・大蛇・双狼・巨熊、そして巨大ゴリラ変身「ビーストモード」で戦う野生の召喚＆変身属性。
 */
export const BEAST_ELEMENT = {
  id: 'beast',
  name: '野獣（BEAST）',
  shortName: '野獣',
  badge: 'BEAST',
  description: '群鳥召喚・首巻き大蛇の鞭・短押し双狼／長押し巨熊の召喚、そして巨大ゴリラへ変身するビーストモードを操る野獣属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '群鳥召喚',
      description: '長押し連射＆浮遊可。タカ・カラス・フクロウを左右交互に召喚し弱追尾で飛ばす(11ダメ・大判定)。',
      speed: CONFIG.BEAST_BIRD_SPEED,
      damage: CONFIG.BEAST_BIRD_DAMAGE,
      cost: CONFIG.BEAST_BIRD_COST,
      interval: CONFIG.BEAST_BIRD_INTERVAL,
    },
    heavy: {
      key: 'RMB',
      name: '大蛇の鞭',
      description: '首の大蛇をムチのようにしならせて噛みつく(22ダメ＋非致死スリップ10ダメ・振り長め・振り中LMB不可・CT4.5s)。',
      range: CONFIG.BEAST_SNAKE_REACH,
      damage: CONFIG.BEAST_SNAKE_DAMAGE,
      cost: CONFIG.BEAST_SNAKE_COST,
      cooldown: CONFIG.BEAST_SNAKE_COOLDOWN,
    },
    special: {
      key: 'E',
      name: '獣召喚(狼/熊)',
      description: '短押し(<0.75s)で高速な双狼(10s・CT11s)、長押し(>=0.75s)で高火力な巨熊(12s・CT18s)を召喚。',
      cooldown: CONFIG.BEAST_WOLF_COOLDOWN,
      cost: CONFIG.BEAST_WOLF_COST,
    },
    defense: {
      key: 'Q',
      name: 'ビーストモード',
      description: '開始時CT60s。12秒間巨大ゴリラに変身(常時20%軽減・専用技へ切替・エアダッシュ＆二段ジャンプ不可)。',
      duration: CONFIG.BEAST_ULT_DURATION,
      cooldown: CONFIG.BEAST_ULT_COOLDOWN,
      cost: CONFIG.BEAST_ULT_COST,
    },
  },
};
