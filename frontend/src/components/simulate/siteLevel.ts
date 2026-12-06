// #204: for Earthquake only, the district's ground and the floor change which recorded
// shake plays. Hidden on purpose: no weights, numbers or ground classes are shown; the
// screen just plays (and names) the resulting level. Pure, so it is unit tested.

import { LEVELS, type LevelKey } from './scenarios';
import type { RoomLocation } from './RoomLocation';

/**
 * The team's simplification for a training demo, not a ground survey (#204). Edit here.
 * soft: one stop stronger; firm: one stop weaker; any other district: unchanged.
 */
export const DISTRICT_GROUND: Readonly<Record<string, 'soft' | 'firm'>> = {
  Avcılar: 'soft',
  Bakırköy: 'soft',
  Bahçelievler: 'soft',
  Beşiktaş: 'soft',
  Beylikdüzü: 'soft',
  Büyükçekmece: 'soft',
  Esenyurt: 'soft',
  Fatih: 'soft',
  Güngören: 'soft',
  Küçükçekmece: 'soft',
  Zeytinburnu: 'soft',
  Beykoz: 'firm',
  Çekmeköy: 'firm',
  Sancaktepe: 'firm',
  Sarıyer: 'firm',
  Sultanbeyli: 'firm',
  Şile: 'firm',
};

/** From this floor up the shake is one stop stronger. */
export const HIGH_FLOOR = 8;

function groundStep(district: string | null): number {
  const g = district ? DISTRICT_GROUND[district] : undefined;
  return g === 'soft' ? 1 : g === 'firm' ? -1 : 0;
}

/** played = clamp(chosen + ground + floor, Moderate, Violent). */
export function playedLevel(chosen: LevelKey, { district, floor }: RoomLocation): LevelKey {
  const i = LEVELS.findIndex((l) => l.key === chosen);
  const step = groundStep(district) + (floor !== null && floor >= HIGH_FLOOR ? 1 : 0);
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, i + step))].key;
}
