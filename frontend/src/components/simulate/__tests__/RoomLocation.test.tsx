// Where the room is (#184): district and floor, a general note, display only.
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { demoV3 } from '../../../api/demoV3';
import { MockSafeTwinApi } from '../../../api/MockSafeTwinApi';
import type { ModuleRunRequest } from '../../../api/types';
import { Simulate } from '../../../screens/SimulateScreen';
import { childCheckTiming, simulateCopy } from '../SimulateFlow';
import { ISTANBUL_DISTRICTS, OUTSIDE_ISTANBUL, locationNote, rememberedLocation } from '../RoomLocation';

childCheckTiming.stepMs = 0;

jest.mock('../LazyPlayer', () => {
  const { Text } = jest.requireActual('react-native');
  return { LazyPlayer: ({ run }: { run: { runId: string } }) => <Text testID="player">{run.runId}</Text> };
});

describe('room location (#184)', () => {
  it('lists Istanbul\'s 39 districts', () => {
    expect(ISTANBUL_DISTRICTS).toHaveLength(39);
    expect(new Set(ISTANBUL_DISTRICTS).size).toBe(39);
  });

  it('notes: general, honest, no numbers or dashes, ending with the survey line', () => {
    const mapped = locationNote({ district: 'Kadıköy', floor: 0 });
    expect(mapped[0]).toBe(
      "In Kadıköy, ground conditions vary from street to street. Soft or filled ground can make shaking stronger. Istanbul's ground studies: depremzemin.ibb.istanbul",
    );
    expect(mapped[1]).toMatch(/^On the ground floor/);
    expect(mapped.at(-1)).toBe('General guidance, not a site survey.');
    // No per-district coverage claims (unverified, the leader, #185): the same line everywhere.
    for (const d of ISTANBUL_DISTRICTS) {
      expect(locationNote({ district: d, floor: null })).toEqual([
        `In ${d}, ground conditions vary from street to street. Soft or filled ground can make shaking stronger. Istanbul's ground studies: depremzemin.ibb.istanbul`,
        'General guidance, not a site survey.',
      ]);
    }
    expect(locationNote({ district: null, floor: 3 })[0]).toMatch(/^On a middle floor/);
    expect(locationNote({ district: null, floor: 1 })[0]).toMatch(/^On the ground floor/);
    expect(locationNote({ district: null, floor: 12 })[0]).toMatch(/^On a high floor/);
    expect(locationNote({ district: OUTSIDE_ISTANBUL, floor: null })).toEqual([]);
    expect(locationNote({ district: null, floor: null })).toEqual([]);
    for (const d of ISTANBUL_DISTRICTS) {
      for (const f of [0, 3, 20]) {
        const text = locationNote({ district: d, floor: f }).join(' ');
        expect(text).not.toMatch(/—|–|magnitude|will |\b\d+(\.\d+)? ?(g|m|%)\b/i);
      }
    }
  });

  it('on Simulate: pick a district and a floor, see the note; the run request is exactly the same', async () => {
    const api = new MockSafeTwinApi();
    const asked: ModuleRunRequest[] = [];
    const real = api.runModule.bind(api);
    api.runModule = (id, req) => {
      asked.push(req);
      return real(id, req);
    };
    await render(<Simulate api={api} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Earthquake' }));
    await fireEvent.press(screen.getByRole('button', { name: /^District:/ }));
    await fireEvent.press(within(screen.getByTestId('district-list')).getByRole('radio', { name: 'Kadıköy' }));
    for (let i = 0; i < 7; i += 1) await fireEvent.press(screen.getByRole('button', { name: 'Higher floor' }));
    expect(screen.getByRole('adjustable', { name: 'Floor' })).toHaveAccessibilityValue({ text: 'Floor 6' });
    const note = within(screen.getByTestId('location-note'));
    expect(note.getByText(/^In Kadıköy, ground conditions vary/)).toBeOnTheScreen();
    expect(note.queryByText(/has mapped|does not cover/)).toBeNull();
    expect(note.getByText(/^On a high floor/)).toBeOnTheScreen();
    expect(note.getByText('General guidance, not a site survey.')).toBeOnTheScreen();
    expect(rememberedLocation()).toEqual({ district: 'Kadıköy', floor: 6 });

    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    await screen.findByTestId('run-result');
    // Display only: the recorded Violent request, byte for byte.
    expect(asked).toEqual([demoV3.requests.baseline]);
  });

  it('is remembered for the session, and Skip clears it', async () => {
    await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Earthquake' }));
    expect(screen.getByRole('button', { name: 'District: Kadıköy' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'District: Kadıköy' }));
    await fireEvent.press(within(screen.getByTestId('district-list')).getByRole('radio', { name: 'Skip' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Skip floor' }));
    expect(screen.queryByTestId('location-note')).toBeNull();
    expect(rememberedLocation()).toEqual({ district: null, floor: null });
  });

  it('only Earthquake asks for it', async () => {
    await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Child Safety' }));
    expect(screen.queryByTestId('room-location')).toBeNull();
  });
});
