import { CONFIG } from '../config.js';

/**
 * 新属性「森（FOREST）」
 * コンセプト：木と蔦のボクセル弓で戦う中〜遠距離スナイパー型。
 * ホーミングなし・細い当たり判定で当てるのは少し難しいが、高火力と毒・三連強化で大きなリターンを得る。
 */
export const FOREST_ELEMENT = {
  id: 'forest',
  name: '森（FOREST）',
  shortName: '森',
  badge: 'FOREST',
  description: 'セミオート速射矢・ズーム付き強弓狙撃・非致死スリップ毒矢・2秒三連強化を操る弓特化属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '速射矢',
      description: '1クリック1発のセミオート矢（長押し不可・最小CD 0.26s）。細判定だが12ダメと高火力。',
      speed: CONFIG.FOREST_ARROW_SPEED,
      damage: CONFIG.FOREST_ARROW_DAMAGE,
      wallDamage: CONFIG.FOREST_ARROW_WALL_DAMAGE,
      cost: CONFIG.FOREST_ARROW_COST,
      interval: CONFIG.FOREST_ARROW_INTERVAL,
    },
    heavy: {
      key: 'RMB',
      name: '強弓狙撃',
      description: '長押しチャージ中に画面が少しズームされ、最大175m/s・38ダメの高威力矢を放つ。',
      minSpeed: CONFIG.FOREST_SNIPE_MIN_SPEED,
      maxSpeed: CONFIG.FOREST_SNIPE_MAX_SPEED,
      minDamage: CONFIG.FOREST_SNIPE_MIN_DAMAGE,
      maxDamage: CONFIG.FOREST_SNIPE_MAX_DAMAGE,
      cost: CONFIG.FOREST_SNIPE_COST,
      cooldown: CONFIG.FOREST_SNIPE_COOLDOWN,
      chargeTime: CONFIG.FOREST_SNIPE_CHARGE_TIME,
    },
    special: {
      key: 'E',
      name: '毒矢',
      description: '押した瞬間に即発射。直撃8ダメ＋4.8秒スリップ毒（計24ダメ・HP1止め・再ヒットで時間リセット）。',
      speed: CONFIG.FOREST_POISON_SPEED,
      damage: CONFIG.FOREST_POISON_IMPACT_DAMAGE,
      cost: CONFIG.FOREST_POISON_COST,
      cooldown: CONFIG.FOREST_POISON_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: '三連強化',
      description: '2.0秒間、左クリックの速射矢が3方向同時発射に強化される（終了後CD 6.0秒）。',
      duration: CONFIG.FOREST_BUFF_DURATION,
      cooldown: CONFIG.FOREST_BUFF_COOLDOWN,
      cost: CONFIG.FOREST_BUFF_COST,
    },
  },
};
