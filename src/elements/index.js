import { AETHER_ELEMENT } from './aether.js';
import { EARTH_ELEMENT } from './earth.js';
import { FOREST_ELEMENT } from './forest.js';
import { WIND_ELEMENT } from './wind.js';
import { ICE_ELEMENT } from './ice.js';
import { LIGHTNING_ELEMENT } from './lightning.js';
import { DARK_ELEMENT } from './dark.js';
import { FIRE_ELEMENT } from './fire.js';
import { BLAST_ELEMENT } from './blast.js';
import { BEAST_ELEMENT } from './beast.js';

export const ELEMENT_REGISTRY = {
  [AETHER_ELEMENT.id]: AETHER_ELEMENT,
  [EARTH_ELEMENT.id]: EARTH_ELEMENT,
  [FOREST_ELEMENT.id]: FOREST_ELEMENT,
  [WIND_ELEMENT.id]: WIND_ELEMENT,
  [ICE_ELEMENT.id]: ICE_ELEMENT,
  [LIGHTNING_ELEMENT.id]: LIGHTNING_ELEMENT,
  [DARK_ELEMENT.id]: DARK_ELEMENT,
  [FIRE_ELEMENT.id]: FIRE_ELEMENT,
  [BLAST_ELEMENT.id]: BLAST_ELEMENT,
  [BEAST_ELEMENT.id]: BEAST_ELEMENT,
};

export const ELEMENT_LIST = Object.values(ELEMENT_REGISTRY);

export function getDefaultElementId() {
  return AETHER_ELEMENT.id;
}

export function normalizeElementId(rawId) {
  if (typeof rawId === 'string' && ELEMENT_REGISTRY[rawId]) {
    return rawId;
  }
  return getDefaultElementId();
}

export function getElementById(id) {
  return ELEMENT_REGISTRY[normalizeElementId(id)];
}
