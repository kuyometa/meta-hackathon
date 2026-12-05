import { fixtures } from '../../../api/fixtures';
import { addDoor } from '../../confirm/twinEdits';
import { roomSummary } from '../reportModel';

describe('report model', () => {
  it('room: size source and door origin', () => {
    expect(roomSummary(fixtures.demoRoom).sizeText).toMatch(/demo values$/);
    const est = { ...fixtures.demoRoom, room: { ...fixtures.demoRoom.room, dimensionsM: { ...fixtures.demoRoom.room.dimensionsM, source: 'model_estimate' as const } } };
    expect(roomSummary(est).sizeText).toMatch(/estimated automatically$/);
    const noDoor = { ...fixtures.demoRoom, openings: [] };
    expect(roomSummary(noDoor).door).toBe('No door marked');
    const placed = addDoor(noDoor, { id: 'door_user_01', kind: 'door', position: [0, 0, 2.5], widthM: 0.9 });
    expect(roomSummary(placed).door).toBe('Door placed by you');
  });
});
