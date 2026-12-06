import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { demoV3 } from '../../api/demoV3';
import { ApiError } from '../../api/errors';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult } from '../../api/types';
import { ideasCopy, ideasTiming } from '../../components/simulate/IdeasAfterPlayback';
import { childCheckTiming, simulateCopy } from '../../components/simulate/SimulateFlow';
import { forgetLocation } from '../../components/simulate/RoomLocation';
import { Simulate, simulateScreenCopy } from '../SimulateScreen';

childCheckTiming.stepMs = 0;
ideasTiming.thinkMs = 0;

/** The shake plays to its end (#203). */
/** Ends the (mocked) playback once the check has finished and the player is shown. */
const endPlayback = async () => fireEvent.press(await screen.findByRole('button', { name: 'End playback' }));

// The 3D replay is a WebView; here it is a marker that shows which run it would play.
jest.mock('../../components/simulate/LazyPlayer', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    // A marker of the run it would play, and a stand-in for the shake's end (#203).
    LazyPlayer: ({ run, sessionId, onPlayback }: { run: { runId: string }; sessionId: string; onPlayback?: (s: string) => void }) => (
      <>
        <Text testID="player">{`${sessionId}:${run.runId}`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="End playback" onPress={() => onPlayback?.('ended')} />
        <Pressable accessibilityRole="button" accessibilityLabel="Replay playback" onPress={() => onPlayback?.('playing')} />
      </>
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
  beforeEach(() => forgetLocation());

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
    await endPlayback();
    await result.findByTestId('ideas');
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

  it('district and floor quietly change the played level (#204): Beşiktaş, floor 10, Very strong → Violent', async () => {
    const api = new MockSafeTwinApi();
    const asked: ModuleRunRequest[] = [];
    const real = api.runModule.bind(api);
    api.runModule = (id, req) => {
      asked.push(req);
      return real(id, req);
    };
    await setup(api);
    await fireEvent.press(screen.getByRole('button', { name: 'District: not set' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Beşiktaş' }));
    for (let i = 0; i <= 10; i += 1) await fireEvent.press(screen.getByRole('button', { name: 'Higher floor' }));
    expect(screen.getByText('Floor 10')).toBeOnTheScreen();
    const slider = screen.getByTestId('intensity-slider');
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(slider).toHaveAccessibilityValue({ text: 'Very strong' });
    // The questions show no weights or ground class (the general note stays as it was).
    expect(screen.queryByText(/firm|\+1|−1|one stop/i)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    await screen.findByTestId('run-result');
    expect(asked[0].scenario?.id).toBe('shake_training_strong_v1'); // Violent's recording
    expect(within(screen.getByTestId('check-steps')).getByLabelText('Shaking the room · Violent: done')).toBeOnTheScreen();
    // Never shown: the weights or the ground class.
    expect(screen.queryByText(/soft|firm|\+1|−1|-1/i)).toBeNull();
  });

  it('no district or floor: the chosen level plays unchanged (#204)', async () => {
    const api = new MockSafeTwinApi();
    const asked: ModuleRunRequest[] = [];
    const real = api.runModule.bind(api);
    api.runModule = (id, req) => {
      asked.push(req);
      return real(id, req);
    };
    await setup(api);
    await fireEvent(screen.getByTestId('intensity-slider'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    await screen.findByTestId('run-result');
    expect(asked[0].scenario?.id).toBe('shake_training_mmi8_v1'); // Severe
  });

  describe('the shake first, then Glimmer (#203)', () => {
    afterEach(() => {
      ideasTiming.thinkMs = 0;
    });

    it('during playback: no What happened and no ideas; at the end Glimmer thinks, then its ideas', async () => {
      ideasTiming.thinkMs = 30;
      await setup();
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
      const result = within(await screen.findByTestId('run-result'));
      expect(result.queryByText('What happened')).toBeNull();
      expect(result.queryByTestId('ideas-thinking')).toBeNull();
      expect(result.queryByTestId('ideas')).toBeNull();

      await endPlayback();
      expect(result.getByText(ideasCopy.thinking)).toBeOnTheScreen();
      const ideas = within(await result.findByTestId('ideas'));
      expect(ideas.getByRole('header', { name: `${ideasCopy.title}.` })).toBeOnTheScreen();
      expect(ideas.getByTestId('glimmer-credit')).toBeOnTheScreen();
      expect(ideas.queryByTestId('rule-based')).toBeNull();
      expect(result.queryByTestId('ideas-thinking')).toBeNull();
      // "What happened" comes back below the ideas.
      expect(result.getByText('What happened')).toBeOnTheScreen();
    });

    it('a replay resets the sequence; the end brings the ideas back', async () => {
      await setup();
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
      const result = within(await screen.findByTestId('run-result'));
      await endPlayback();
      await result.findByTestId('ideas');
      await fireEvent.press(result.getByRole('button', { name: 'Replay playback' }));
      expect(result.queryByTestId('ideas')).toBeNull();
      expect(result.queryByText('What happened')).toBeNull();
      await endPlayback();
      expect(await result.findByTestId('ideas')).toBeOnTheScreen();
    });

    it('a new level resets it too', async () => {
      await setup();
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
      await endPlayback();
      await screen.findByTestId('ideas');
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.another }));
      await fireEvent.press(await screen.findByRole('radio', { name: 'Earthquake' }));
      await fireEvent(screen.getByTestId('intensity-slider'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
      await screen.findByTestId('run-result');
      expect(screen.queryByTestId('ideas')).toBeNull();
      expect(screen.queryByTestId('ideas-thinking')).toBeNull();
    });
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
      await endPlayback();
      await result.findByTestId('ideas');
      expect(result.getByTestId('player')).toBeOnTheScreen();
      expect(result.queryByText('◐ Saved run')).toBeNull();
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
