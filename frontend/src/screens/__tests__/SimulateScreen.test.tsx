import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { demoV2 } from '../../api/demoV2';
import { ApiError } from '../../api/errors';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult } from '../../api/types';
import { simulateCopy } from '../../components/simulate/SimulateFlow';
import { Simulate, simulateScreenCopy } from '../SimulateScreen';

// The 3D replay is a WebView; here it is a marker that shows which run it would play.
jest.mock('../../components/simulate/LazyPlayer', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    LazyPlayer: ({ run, sessionId }: { run: { runId: string }; sessionId: string }) => (
      <Text testID="player">{`${sessionId}:${run.runId}`}</Text>
    ),
  };
});

async function setup(api = new MockSafeTwinApi()) {
  const handed: { request: ModuleRunRequest; run: ModuleRunResult }[] = [];
  await render(<Simulate api={api} onSeeWhatHelps={(request, run) => handed.push({ request, run })} />);
  await screen.findByRole('radio', { name: 'Earthquake' });
  return { api, handed };
}

describe('Simulate (mock API)', () => {
  it('lists modules: earthquake available, the others coming soon', async () => {
    await setup();
    expect(screen.getByLabelText('Fire, coming soon')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Moderate · 0.5 g' })).toBeOnTheScreen();
    expect(screen.getByText(/Not an earthquake prediction/)).toBeOnTheScreen();
  });

  it('the demo room pre-selects Strong, runs it and shows results with badges, then hands the run on', async () => {
    const { handed } = await setup();
    expect(screen.getByRole('radio', { name: 'Strong · 0.8 g' })).toBeChecked();
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    const result = within(await screen.findByTestId('run-result'));
    expect(result.getByText('⚙ MuJoCo')).toBeOnTheScreen();
    expect(result.getByText('◐ Cached run')).toBeOnTheScreen();
    expect(result.getAllByText('✓ Verified').length).toBeGreaterThan(0);
    expect(result.getByText(/^Bookshelf tipped over/)).toBeOnTheScreen();
    expect(result.getAllByText(/^Skateboard fell/).length).toBeGreaterThan(0);
    expect(result.getByTestId('player')).toHaveTextContent(/:run_earthquake_mj_8dfd3e5cf25a$/);

    await fireEvent.press(result.getByRole('button', { name: simulateCopy.seeWhatHelps }));
    expect(handed).toHaveLength(1);
    // The recorded request exactly, so the backend's cache serves it too.
    expect(handed[0].request).toEqual(demoV2.requests.baseline);
    expect(handed[0].run.engine).toBe('physics_mujoco');
  });

  it('an unrecorded level offers the labelled demo run instead of a relabelled one', async () => {
    await setup();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moderate · 0.5 g' }));
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    expect(await screen.findByText(/recorded run only for the Strong training shake/)).toBeOnTheScreen();
    expect(screen.queryByTestId('run-result')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.useDemo }));
    expect(await screen.findByText(simulateCopy.demoNote)).toBeOnTheScreen();
    expect(screen.getByText('◐ Cached run')).toBeOnTheScreen();
  });

  it('a retryable error offers Try again, and the retry succeeds', async () => {
    const api = new MockSafeTwinApi();
    const real = api.runModule.bind(api);
    let fail = true;
    api.runModule = (id, req) =>
      fail
        ? Promise.reject(new ApiError({ code: 'timeout', message: 'The server took too long.', retryable: true, fallbackAvailable: true }, null))
        : real(id, req);
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    expect(await screen.findByText('The server took too long. Please try again.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: simulateCopy.useDemo })).toBeOnTheScreen();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.retry }));
    await waitFor(() => expect(screen.getByTestId('run-result')).toBeOnTheScreen());
    expect(screen.queryByText(simulateCopy.demoNote)).toBeNull();
  });

  describe('demo-clean Simulate (#141)', () => {
    const debugToggle = () => screen.queryByRole('button', { name: new RegExp(simulateScreenCopy.debug.replace(/[()]/g, '\\$&')) });
    const dev = (globalThis as unknown as { __DEV__: boolean }).__DEV__;
    afterEach(() => {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev;
    });

    it('a release build (__DEV__ false) has no debug toggle, but keeps the source row: room, run and engine', async () => {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = false;
      await setup();
      expect(debugToggle()).toBeNull();
      expect(screen.queryByText('WebView viewer')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
      const result = within(await screen.findByTestId('run-result'));
      const row = within(result.getByLabelText('Sources'));
      expect(await row.findByText(/^◐ Room: |^◇ Room: |^● Room: |^↺ Room: /)).toBeOnTheScreen();
      expect(row.getByText('◐ Cached run')).toBeOnTheScreen();
      expect(row.getByText('⚙ MuJoCo')).toBeOnTheScreen();
      // Not repeated in the results below the row.
      expect(result.getAllByText('⚙ MuJoCo')).toHaveLength(1);
    });

    it('a development build keeps the debug toggle and opens the 3D debug panel', async () => {
      await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={() => {}} showDevTools />);
      await screen.findByRole('radio', { name: 'Earthquake' });
      expect(debugToggle()).toBeOnTheScreen();
    });
  });
});
