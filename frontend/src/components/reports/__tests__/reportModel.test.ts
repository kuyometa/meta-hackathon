import { fixtures } from '../../../api/fixtures';
import { addDoor } from '../../confirm/twinEdits';
import { detectorText, roomSummary } from '../reportModel';

describe('report model', () => {
  it('room: size source and door origin', () => {
    expect(roomSummary(fixtures.demoRoom).sizeText).toMatch(/recorded values$/);
    const est = { ...fixtures.demoRoom, room: { ...fixtures.demoRoom.room, dimensionsM: { ...fixtures.demoRoom.room.dimensionsM, source: 'model_estimate' as const } } };
    expect(roomSummary(est).sizeText).toMatch(/estimated automatically$/);
    const noDoor = { ...fixtures.demoRoom, openings: [] };
    expect(roomSummary(noDoor).door).toBe('No door marked');
    const placed = addDoor(noDoor, { id: 'door_user_01', kind: 'door', position: [0, 0, 2.5], widthM: 0.9 });
    expect(roomSummary(placed).door).toBe('Door placed by you');
  });
});

describe('detector line', () => {
  it('names the detector from each object.source, never a fixed label', () => {
    expect(detectorText(fixtures.demoRoom)).toBe('recorded values');
    expect(detectorText(fixtures.scannedRoom)).toBe('SAM 3');
    const [first, ...rest] = fixtures.scannedRoom.objects;
    const mixed = {
      ...fixtures.scannedRoom,
      objects: [{ ...first, source: 'sam31' as const }, ...rest, { ...first, id: 'obj_user', source: 'user' as const }],
    };
    expect(detectorText(mixed)).toBe('SAM 3.1 (1), SAM 3 (8), added by you (1)');
  });
});
