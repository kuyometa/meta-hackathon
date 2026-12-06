import { DISTRICT_GROUND, playedLevel } from '../siteLevel';
import { ISTANBUL_DISTRICTS } from '../RoomLocation';

describe('playedLevel (#204)', () => {
  it.each([
    ['Beşiktaş', 10, 'very_strong', 'violent'],
    ['Sarıyer', 2, 'strong', 'moderate'],
    ['Fatih', 3, 'violent', 'violent'], // clamped
    [null, null, 'severe', 'severe'], // no answers
    ['Sarıyer', 0, 'moderate', 'moderate'], // clamped at the bottom
    ['Kadıköy', 8, 'strong', 'very_strong'], // floor only
    ['Sarıyer', 12, 'severe', 'severe'], // firm and high cancel out
    ['Outside Istanbul', 3, 'strong', 'strong'],
  ] as const)('%s, floor %s, %s → %s', (district, floor, chosen, played) => {
    expect(playedLevel(chosen, { district, floor })).toBe(played);
  });

  it('every district in the table is a real Istanbul district', () => {
    for (const d of Object.keys(DISTRICT_GROUND)) expect(ISTANBUL_DISTRICTS).toContain(d);
  });
});
