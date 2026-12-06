import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { demoV3 } from '../../api/demoV3';
import { ApiError } from '../../api/errors';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult } from '../../api/types';
import { childCheckTiming, simulateCopy } from '../../components/simulate/SimulateFlow';
import { Simulate, simulateScreenCopy } from '../SimulateScreen';

childCheckTiming.stepMs = 0;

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
  // The module picker first; Earthquake opens its questions (#190).
  await fireEvent.press(await screen.findByRole('radio', { name: 'Earthquake' }));
  return { api, handed };
}

describe('Simulate (mock API)', () => {
  it('lists modules: earthquake available, the others coming soon; Earthquake asks its questions', async () => {
    await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={() => {}} />);
    expect(await screen.findByLabelText('Fire, coming soon')).toBeOnTheScreen();
    expect(screen.queryByRole('adjustable', { name: 'Shake intensity' })).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Earthquake' }));
    expect(screen.getByRole('adjustable', { name: 'Shake intensity' })).toBeOnTheScreen();
    expect(screen.getByText(/Training scenario, not an earthquake prediction/)).toBeOnTheScreen();
  });

  it('the demo room opens on Violent, runs it and shows the results, then hands the run on', async () => {
    const { handed } = await setup();
    expect(screen.getByRole('adjustable', { name: 'Shake intensity' })).toHaveAccessibilityValue({ text: 'Violent' });
    expect(
      screen.getByText('Violent shaking, about 0.8 g at floor level. Training scenario, not an earthquake prediction.'),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    const result = within(await screen.findByTestId('run-result'));
    expect(result.getAllByText('✓ Verified').length).toBeGreaterThan(0);
    expect(result.getByText(/^Bookshelf tipped over/)).toBeOnTheScreen();
    expect(result.getAllByText(/^Skateboard fell/).length).toBeGreaterThan(0);
    expect(result.getByTestId('player')).toHaveTextContent(/:run_earthquake_mj_467a2d4d31fd$/);

    await fireEvent.press(result.getByRole('button', { name: simulateCopy.seeWhatHelps }));
    expect(handed).toHaveLength(1);
    // The recorded request exactly, so the backend's cache serves it too.
    expect(handed[0].request).toEqual(demoV3.requests.baseline);
    expect(handed[0].run.engine).toBe('physics_mujoco');
  });

  it('the check plays step by step (#190): physics scene, the shake at its level, the double check', async () => {
    await setup();
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    await screen.findByTestId('run-result');
    const steps = within(screen.getByTestId('check-steps'));
    for (const label of ['Building the physics scene · MuJoCo', 'Shaking the room · Violent', 'Double-checking with the tipping model']) {
      expect(steps.getByLabelText(`${label}: done`)).toBeOnTheScreen();
    }
    expect(screen.getByRole('header', { name: `${simulateCopy.doneTitle}.` })).toBeOnTheScreen();
  });

  it('the slider sets the shake the run asks for (#155)', async () => {
    const api = new MockSafeTwinApi();
    const asked: ModuleRunRequest[] = [];
    const real = api.runModule.bind(api);
    api.runModule = (id, req) => {
      asked.push(req);
      return real(id, req);
    };
    await setup(api);
    const slider = screen.getByTestId('intensity-slider');
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(screen.getByText(/^Severe shaking, about 0\.36 g at floor level/)).toBeOnTheScreen();
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(screen.getByText(/^Very strong shaking, about 0\.25 g at floor level/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].scenario?.id).toBe('shake_training_mmi7_v1');
    expect(asked[0].scenario?.motion?.peakFloorAccelG).toBe(0.25);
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

    it('a release build (__DEV__ false) has no debug toggle and no source labels under the replay', async () => {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = false;
      await setup();
      expect(debugToggle()).toBeNull();
      expect(screen.queryByText('WebView viewer')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
      const result = within(await screen.findByTestId('run-result'));
      expect(result.getByTestId('player')).toBeOnTheScreen();
      expect(result.queryByText('◐ Cached run')).toBeNull();
      expect(result.queryByText('⚙ MuJoCo')).toBeNull();
      expect(result.getByTestId('credit-line')).toHaveTextContent('Muse Glimmer · SAM 3D · MuJoCo');
      // Verification badges on the outcomes stay.
      expect(result.getAllByText('✓ Verified').length).toBeGreaterThan(0);
    });

    it('a development build keeps the debug toggle and opens the 3D debug panel', async () => {
      await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={() => {}} showDevTools />);
      await screen.findByRole('radio', { name: 'Earthquake' });
      expect(debugToggle()).toBeOnTheScreen();
    });
  });
});
