import { demoV3 } from '../../../api/demoV3';
import { nameOfTwin } from '../../agent/agentCopy';
import { exitRows } from '../exitStrip';

const nameOf = nameOfTwin(demoV3.room);

describe('exit strip (#129)', () => {
  it('the anchored bookshelf: Door: blocked → clear', () => {
    expect(exitRows(demoV3.compares.anchorBookshelf, nameOf)).toEqual([
      { id: 'door_01', label: 'Door', before: 'blocked', after: 'clear', text: 'Door: blocked → clear' },
    ]);
  });

  it('a door that stays blocked says so; no exits, no rows', () => {
    const c = demoV3.compares.anchorBookshelf;
    const still = { ...c, diff: { ...c.diff, blockedRoutesAfter: ['door_01'] } };
    expect(exitRows(still, nameOf)[0].text).toBe('Door: blocked → blocked');
    const none = { ...c, diff: { ...c.diff, blockedRoutesBefore: [], blockedRoutesAfter: [] } };
    expect(exitRows(none, nameOf)).toEqual([]);
  });
});
