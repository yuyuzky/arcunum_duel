import { CONFIG } from '../config.js';

/**
 * 新属性「氷（ICE）」v30
 * コンセプト：反りと発光刃文を持つ透き通る氷の日本刀・自動納刀＆居合・氷クナイ・長押しエイム氷鎖フック・ドロンで戦う近接忍者型。
 */
export const ICE_ELEMENT = {
  id: 'ice',
  name: '氷（ICE）',
  shortName: '氷',
  badge: 'ICE',
  description: '反りと発光刃文の氷日本刀（両手三連斬＆居合納刀）・連射クナイ・長押し滞空エイム氷鎖フック・ドロンを操る近接忍者属性。',
  skills: {
    primary: {
      key: 'LMB',
      name: '氷刀三連斬',
      description: '踏み込み前進＋空中浮遊対応の両手三連斬（16→16→22ダメ・不意打ち+6・3段目後0.55sCD）。未使用時は自動納刀。',
      reach: CONFIG.ICE_SLASH_REACH,
      damage: CONFIG.ICE_SLASH_DAMAGE_1,
      cost: CONFIG.ICE_SLASH_COST,
      interval: CONFIG.ICE_SLASH_INTERVAL,
    },
    heavy: {
      key: 'RMB',
      name: '氷のクナイ',
      description: 'チャージなし・長押し連射可能な氷のクナイ投擲（98m/s・9ダメ）。',
      speed: CONFIG.ICE_KUNAI_SPEED,
      damage: CONFIG.ICE_KUNAI_DAMAGE,
      cost: CONFIG.ICE_KUNAI_COST,
      interval: CONFIG.ICE_KUNAI_INTERVAL,
    },
    special: {
      key: 'E',
      name: '氷鎖フック',
      description: '長押しで着弾予測＆空中ホバーエイム、離して射出（最大36m・敵10ダメ＆引き寄せ）。他操作で即キャンセル。',
      range: CONFIG.ICE_HOOK_MAX_RANGE,
      damage: CONFIG.ICE_HOOK_ENEMY_DAMAGE,
      cost: CONFIG.ICE_HOOK_COST,
      cooldown: CONFIG.ICE_HOOK_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: 'ドロン',
      description: '氷霧を残して3.5秒間姿を消す（攻撃・被弾で即解除・終了後CD 8.0秒）。',
      duration: CONFIG.ICE_STEALTH_DURATION,
      cooldown: CONFIG.ICE_STEALTH_COOLDOWN,
      cost: CONFIG.ICE_STEALTH_COST,
    },
  },
};
