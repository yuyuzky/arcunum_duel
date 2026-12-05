import { MistyGorgeStage } from './mistyGorge.js';
import { ArcaneLibraryStage } from './arcaneLibrary.js';
import { CrystalCavernStage } from './crystalCavern.js';

export const STAGE_REGISTRY = [
  {
    id: 'misty_gorge',
    name: '霧峡の古代聖域（開放高層・四方対称）',
    create: () => new MistyGorgeStage(),
  },
  {
    id: 'arcane_library',
    name: '星詠みの大書庫（壁破壊・奈落なし）',
    create: () => new ArcaneLibraryStage(),
  },
  {
    id: 'crystal_cavern',
    name: '天窓の蒼晶洞（大洞窟湖・岩坂＆トンネル・天井粉砕）',
    create: () => new CrystalCavernStage(),
  },
];

export function createStageById(stageId) {
  const entry = STAGE_REGISTRY.find((s) => s.id === stageId) || STAGE_REGISTRY[0];
  return entry.create();
}
