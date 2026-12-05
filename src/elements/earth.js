import { CONFIG } from '../config.js';

/**
 * 新属性「岩（EARTH）」
 * コンセプト：高火力・高ノックバックだが重力・地上制約・近接リスクにより当てにくいパワー型。
 */
export const EARTH_ELEMENT = {
  id: 'earth',
  name: '岩（EARTH）',
  shortName: '岩',
  badge: 'EARTH',
  description: '重力付き巨大岩弾・チャージ式岩グローブ突撃・攻防一体の岩壁隆起・地割れ岩棘を操る高火力属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '岩投擲',
      description: '重力で放物線を描く巨大な岩塊を投げる。弾速と連射は遅いが一撃20ダメの高火力。',
      speed: CONFIG.EARTH_BOULDER_SPEED,
      damage: CONFIG.EARTH_BOULDER_DAMAGE,
      wallDamage: CONFIG.EARTH_BOULDER_WALL_DAMAGE,
      cost: CONFIG.EARTH_BOULDER_COST,
      interval: CONFIG.EARTH_BOULDER_INTERVAL,
    },
    heavy: {
      key: 'RMB',
      name: '岩拳突撃',
      description: '右クリック長押しで岩グローブを凝縮し、敵へ高速飛びつき殴打（最大42ダメ・壁穿孔）。',
      speed: CONFIG.EARTH_RUSH_SPEED,
      minDamage: CONFIG.EARTH_RUSH_MIN_DAMAGE,
      maxDamage: CONFIG.EARTH_RUSH_MAX_DAMAGE,
      wallDamage: CONFIG.EARTH_RUSH_WALL_DAMAGE,
      cost: CONFIG.EARTH_RUSH_COST,
      cooldown: CONFIG.EARTH_RUSH_COOLDOWN,
      chargeTime: CONFIG.EARTH_RUSH_CHARGE_TIME,
    },
    special: {
      key: 'E',
      name: '地割れ岩棘',
      description: '地上専用（空中時は急降下発動）。前方へ走る地割れと岩棘で30ダメ＆打ち上げ（攻撃専用）。',
      speed: CONFIG.EARTH_QUAKE_SPEED,
      range: CONFIG.EARTH_QUAKE_RANGE,
      damage: CONFIG.EARTH_QUAKE_DAMAGE,
      cost: CONFIG.EARTH_QUAKE_COST,
      cooldown: CONFIG.EARTH_QUAKE_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: '岩壁隆起',
      description: '地上専用（空中時は急降下発動）。通常3発・チャージ1発耐久の岩壁を生やし攻防両用。',
      damage: CONFIG.EARTH_WALL_DAMAGE,
      normalHits: CONFIG.EARTH_WALL_NORMAL_HITS,
      cost: CONFIG.EARTH_WALL_COST,
      cooldown: CONFIG.EARTH_WALL_COOLDOWN,
    },
  },
};
