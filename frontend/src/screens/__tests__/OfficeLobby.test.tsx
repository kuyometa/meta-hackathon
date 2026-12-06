// The office lobby as a second recorded room (#195): every module and slider stop plays
// the lobby's own recording, its advice is rule-based, and the bedroom is untouched.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { demoRoomFor } from '../../api/demoRooms';
import { demoLobby } from '../../api/demoLobby';
import { demoV3 } from '../../api/demoV3';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ComparisonResult, ModuleRunRequest, ModuleRunResult } from '../../api/types';
import { childCheckTiming, simulateCopy } from '../../components/simulate/SimulateFlow';
import { Recommendations, recCopy } from '../RecommendationsScreen';
import { Simulate } from '../SimulateScreen';
import { ideasCopy, ideasTiming } from '../../components/simulate/IdeasAfterPlayback';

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
jest.mock('../../components/home/MascotView', () => ({ MascotView: () => null }));

const LOBBY = demoLobby.sessionId;
ideasTiming.thinkMs = 0;
childCheckTiming.stepMs = 0;

describe('Office lobby: the recordings (#195)', () => {
  it('is its own room: 7 objects, the one door, a session apart from the bedroom', () => {
    expect(LOBBY).not.toBe(demoV3.sessionId);
    expect(demoLobby.room.objects).toHaveLength(7);
    expect(demoRoomFor(LOBBY)?.title).toBe('Office lobby');
    expect(demoRoomFor(demoV3.sessionId)?.title).toBe('Bedroom');
  });

  it('every slider stop: baseline, the anchored booth and all fixes replay the lobby runs, with their poses', async () => {
    const api = new MockSafeTwinApi();
    expect(demoLobby.levels).toHaveLength(5);
    for (const level of demoLobby.levels) {
      for (const key of ['baseline', 'anchorOne', 'fixed'] as const) {
        const run = await api.runModule('earthquake', level.requests[key]);
        expect(run.runId).toBe(level.runs[key].runId);
        expect(run.source).toBe('cached_run');
        const poses = await api.getPoses(run.playback.keyframesUrl!);
        expect(poses.runId).toBe(run.runId);
      }
      for (const key of ['anchorOne', 'fixed'] as const) {
        const c = await api.compare('earthquake', level.requests[key]);
        expect(c.withInterventions.runId).toBe(level.runs[key].runId);
      }
      const advice = await api.getAgentAnalysis({
        apiVersion: 'v1',
        sessionId: LOBBY,
        moduleId: 'earthquake',
        runId: level.runs.baseline.runId,
      } as never);
      expect(advice.source).toBe('demo');
      expect(advice.runId).toBe(level.runs.baseline.runId);
    }
    // The one anchor is the phone booth (levels.json 'anchor-booth'), never the bookshelf.
    expect(demoLobby.requests.anchorOne.interventions).toEqual([{ type: 'anchor_assumed', objectId: 'obj_03' }]);
  });
});

async function simulateLobby() {
  const handed: { request: ModuleRunRequest; run: ModuleRunResult }[] = [];
  await render(<Simulate api={new MockSafeTwinApi()} sessionId={LOBBY} onSeeWhatHelps={(request, run) => handed.push({ request, run })} />);
  return handed;
}

describe('Office lobby: Simulate (#195)', () => {
  it('Earthquake on Violent: the phone booth tips over, played from the lobby run', async () => {
    const handed = await simulateLobby();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Earthquake' }));
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
    const result = within(await screen.findByTestId('run-result'));
    expect(result.getByTestId('player')).toHaveTextContent(`${LOBBY}:${demoLobby.runs.baseline.runId}`);
    await fireEvent.press(result.getByRole('button', { name: 'End playback' }));
    // No Glimmer recording for the lobby (#203): rule-based advice, never titled Glimmer's.
    const ideas = within(await result.findByTestId('ideas'));
    expect(ideas.getByRole('header', { name: `${ideasCopy.ruleTitle}.` })).toBeOnTheScreen();
    expect(ideas.getByTestId('rule-based')).toBeOnTheScreen();
    expect(result.queryByText(ideasCopy.title)).toBeNull();
    expect(result.queryByText(ideasCopy.thinking)).toBeNull();
    expect(result.getAllByText(/^Phone booth tipped over/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/not recorded|bookshelf/i)).toBeNull();
    await fireEvent.press(result.getByRole('button', { name: simulateCopy.seeWhatHelps }));
    expect(handed[0].request).toEqual({ ...demoLobby.requests.baseline, interventions: [] });
  });

  it('every slider stop runs its lobby recording', async () => {
    const api = new MockSafeTwinApi();
    const runs: string[] = [];
    const real = api.runModule.bind(api);
    api.runModule = async (id, req) => {
      const r = await real(id, req);
      runs.push(r.runId);
      return r;
    };
    await render(<Simulate api={api} sessionId={LOBBY} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Earthquake' }));
    for (let stop = 4; stop >= 0; stop -= 1) {
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.run }));
      await screen.findByTestId('run-result');
      await fireEvent.press(screen.getByRole('button', { name: simulateCopy.another }));
      await fireEvent.press(await screen.findByRole('radio', { name: 'Earthquake' }));
      // The slider keeps its stop between checks: one step down each time.
      await fireEvent(screen.getByTestId('intensity-slider'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    }
    expect(runs).toEqual([...demoLobby.levels].reverse().map((l) => l.runs.baseline.runId));
    expect(screen.queryByText(/not recorded/i)).toBeNull();
  });

  it('Child Safety: the booth and the two tall plants, from the lobby run', async () => {
    await simulateLobby();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Child Safety' }));
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.checkRoom }));
    const findings = within(await screen.findByTestId('rule-findings'));
    expect(findings.getByText(/phone booth is 2\.18 m tall/)).toBeOnTheScreen();
    expect(findings.getAllByText(/potted plant is 1\.\d+ m tall/)).toHaveLength(2);
  });

  it('Wheelchair Accessibility: "No problems found." and nothing to fix', async () => {
    await simulateLobby();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Wheelchair Accessibility' }));
    const result = within(await screen.findByTestId('run-result'));
    expect(result.getByText(simulateCopy.noProblems)).toBeOnTheScreen();
    expect(result.queryByText(simulateCopy.nothingFlagged)).toBeNull();
    expect(result.queryByRole('button', { name: simulateCopy.seeWhatHelps })).toBeNull();
  });
});

describe('Office lobby: advice (#195)', () => {
  async function adviceSetup() {
    const api = new MockSafeTwinApi();
    const compared: ComparisonResult[] = [];
    await render(
      <Recommendations api={api} request={demoLobby.requests.baseline} onCompare={(c) => compared.push(c)} />,
    );
    await screen.findByRole('header', { name: `${recCopy.ruleTitle}.` });
    return compared;
  }

  it('is rule-based ("What to fix first." with its note), never Glimmer', async () => {
    await adviceSetup();
    expect(screen.getByTestId('rule-based')).toBeOnTheScreen();
    expect(screen.queryByTestId('glimmer-credit')).toBeNull();
    expect(screen.getByText('Consider anchoring the phone booth to the wall or floor')).toBeOnTheScreen();
  });

  it('Try this fix on the booth → the recorded anchor-booth compare; Try all fixes → the recorded fixed set', async () => {
    const compared = await adviceSetup();
    await fireEvent.press(within(screen.getByTestId('rec-rec_01')).getByRole('button', { name: /Try this fix/ }));
    await waitFor(() => expect(compared).toHaveLength(1));
    expect(compared[0].withInterventions.runId).toBe(demoLobby.runs.anchorOne.runId);
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${recCopy.tryAll}`) }));
    await waitFor(() => expect(compared).toHaveLength(2));
    expect(compared[1].withInterventions.runId).toBe(demoLobby.runs.fixed.runId);
  });
});

describe('Ideas after the rule checks (the human)', () => {
  beforeAll(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../../components/simulate/IdeasAfterPlayback').ideasTiming.thinkMs = 0;
  });

  it.each([
    ['Child Safety', demoV3.sessionId],
    ['Wheelchair Accessibility', demoV3.sessionId],
    ['Child Safety', LOBBY],
  ] as const)('%s (%s): the ideas follow the findings, rule-based, never titled Glimmer', async (module, sessionId) => {
    await render(<Simulate api={new MockSafeTwinApi()} sessionId={sessionId} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: module }));
    if (module === 'Child Safety') await fireEvent.press(screen.getByRole('button', { name: simulateCopy.checkRoom }));
    const ideas = within(await screen.findByTestId('ideas'));
    expect(ideas.getByRole('header', { name: 'What to fix first.' })).toBeOnTheScreen();
    expect(ideas.queryByTestId('glimmer-credit')).toBeNull();
    expect(ideas.getByTestId('rule-based')).toBeOnTheScreen();
  });

  it('the lobby wheelchair check found nothing: no ideas, nothing to fix', async () => {
    await render(<Simulate api={new MockSafeTwinApi()} sessionId={LOBBY} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Wheelchair Accessibility' }));
    await screen.findByTestId('run-result');
    expect(screen.queryByTestId('ideas')).toBeNull();
    expect(screen.queryByTestId('ideas-thinking')).toBeNull();
  });
});
