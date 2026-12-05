import { CONFIG } from '../config.js';

/**
 * 新属性「爆裂（BLAST）」v52
 * コンセプト：広範囲の時限爆発・加速爆弾・5連拡散爆弾・ロケットジャンプ・
 * そして開始時CT60秒のアルティメット「紅蓮極大爆裂（EXPLOSION）」で戦う爆破特化型。
 */
export const BLAST_ELEMENT = {
  id: 'blast',
  name: '爆裂（BLAST）',
  shortName: '爆裂',
  badge: 'BLAST',
  description: '壁・床・敵に付着する時限爆弾、加速高火力弾、5連拡散弾、そして4秒詠唱で360度極大爆発を放つ爆裂属性（自爆はHP1残存＆爆風ジャンプ可）。',
  skills: {
    primary: {
      key: 'LMB',
      name: '時限爆裂弾',
      description: '短押し即射／長押しホバー狙い。壁・床・敵に付着し0.65秒後に広範囲爆発(22ダメ・建物2〜3発破壊・爆風ジャンプ可)。',
      speed: CONFIG.BLAST_BOMB_SPEED,
      damage: CONFIG.BLAST_BOMB_DAMAGE,
      cost: CONFIG.BLAST_BOMB_COST,
      interval: CONFIG.BLAST_BOMB_COOLDOWN,
    },
    heavy: {
      key: 'RMB',
      name: '加速爆裂弾',
      description: '長押しホバー狙い可。ほぼ停止から急加速する高火力小型弾(34ダメ・CT5秒)。着弾即爆発、時間経過でも空中起爆。',
      damage: CONFIG.BLAST_ACCEL_DAMAGE,
      cost: CONFIG.BLAST_ACCEL_COST,
      cooldown: CONFIG.BLAST_ACCEL_COOLDOWN,
    },
    special: {
      key: 'E',
      name: '5連拡散爆裂弾',
      description: '長押しホバー狙い可。前方5方向へ重力落下する時限爆弾(0.55秒起爆)を拡散投擲(CT9秒・面制圧＆地形破壊)。',
      damage: CONFIG.BLAST_SCATTER_DAMAGE,
      cost: CONFIG.BLAST_SCATTER_COST,
      cooldown: CONFIG.BLAST_SCATTER_COOLDOWN,
    },
    defense: {
      key: 'Q',
      name: '極大爆裂(ULT)',
      description: '開始時CT60秒。現在HP半分消費・4秒硬直(被ダメ75%カット)後、自分中心に半径44m・360度極大爆発(90〜50ダメ)＋爆発範囲内の全破壊可能物を波紋状に一斉更地化。',
      duration: CONFIG.BLAST_ULT_CHARGE_TIME,
      cooldown: CONFIG.BLAST_ULT_COOLDOWN,
      cost: CONFIG.BLAST_ULT_COST,
    },
  },
};
