// The Home mascot (#186): lazy, labelled, and a still image if the 3D view fails.
import { act, render, screen } from '@testing-library/react-native';

import { Mascot, MASCOT_DELAY_MS, MASCOT_LABEL, MASCOT_TIMEOUT_MS } from '../Mascot';

let fail: (() => void) | null = null;
jest.mock('../MascotView', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    MascotView: ({ onFail }: { onFail: () => void }) => {
      fail = onFail;
      return <Text testID="mascot-3d">3d</Text>;
    },
  };
});

describe('Home mascot (#186)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    fail = null;
  });
  afterEach(() => jest.useRealTimers());

  it('is labelled, and mounts the 3D view only after Home has drawn', async () => {
    await render(<Mascot />);
    expect(screen.getByRole('image', { name: MASCOT_LABEL })).toBeOnTheScreen();
    expect(screen.queryByTestId('mascot-3d')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(MASCOT_DELAY_MS);
    });
    expect(await screen.findByTestId('mascot-3d')).toBeOnTheScreen();
  });

  it('shows the still image when WebGL or the model fails', async () => {
    await render(<Mascot />);
    await act(async () => {
      jest.advanceTimersByTime(MASCOT_DELAY_MS);
    });
    await screen.findByTestId('mascot-3d');
    await act(async () => fail?.());
    expect(screen.getByTestId('mascot-still')).toBeOnTheScreen();
    expect(screen.queryByTestId('mascot-3d')).toBeNull();
  });

  it('shows the still image if the 3D view takes too long', async () => {
    await render(<Mascot />);
    await act(async () => {
      jest.advanceTimersByTime(MASCOT_DELAY_MS);
    });
    await screen.findByTestId('mascot-3d');
    await act(async () => {
      jest.advanceTimersByTime(MASCOT_TIMEOUT_MS);
    });
    expect(screen.getByTestId('mascot-still')).toBeOnTheScreen();
  });

  it('the bundled mascot is within budget (at most 2 MB)', () => {
    const fs = jest.requireActual<{ statSync(p: string): { size: number } }>('fs');
    const bytes = fs.statSync(`${process.cwd()}/assets/mascot/mascot.glb`).size;
    expect(bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
  });
});
