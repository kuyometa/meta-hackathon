import { demoV2 } from '../../../api/demoV2';
import { nameOfTwin } from '../../agent/agentCopy';
import { exitRows } from '../exitStrip';

const nameOf = nameOfTwin(demoV2.room);

describe('exit strip (#129)', () => {
  it('the anchored bookshelf: Door: blocked → clear', () => {
    expect(exitRows(demoV2.compares.anchorBookshelf, nameOf)).toEqual([
      { id: 'door_01', label: 'Door', before: 'blocked', after: 'clear', text: 'Door: blocked → clear' },
    ]);
  });

  it('a door that stays blocked says so; no exits, no rows', () => {
    const c = demoV2.compares.anchorBookshelf;
    const still = { ...c, diff: { ...c.diff, blockedRoutesAfter: ['door_01'] } };
    expect(exitRows(still, nameOf)[0].text).toBe('Door: blocked → blocked');
    const none = { ...c, diff: { ...c.diff, blockedRoutesBefore: [], blockedRoutesAfter: [] } };
    expect(exitRows(none, nameOf)).toEqual([]);
  });
});
