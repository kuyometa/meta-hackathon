import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ComparisonResult } from '../../api/types';
import { Compare } from '../CompareScreen';
import { Recommendations, recCopy } from '../RecommendationsScreen';

jest.mock('../../components/simulate/LazyPlayer', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    LazyPlayer: ({ run, sessionId }: { run: { runId: string }; sessionId: string }) => (
      <Text testID="player">{`${sessionId}:${run.runId}`}</Text>
    ),
  };
});

async function setup(api = new MockSafeTwinApi()) {
  const compared: ComparisonResult[] = [];
  await render(<Recommendations api={api} onCompare={(c) => compared.push(c)} />);
  await screen.findByText(recCopy.title);
  return { api, compared };
}

describe('Recommendations (mock API)', () => {
  it('shows the analysis with source, engine and verification badges', async () => {
    await setup();
    const badges = within(screen.getByTestId('agent-badges'));
    expect(badges.getByText('◇ Demo')).toBeOnTheScreen();
    expect(badges.getByText('⚙ MuJoCo')).toBeOnTheScreen();
    expect(screen.getByText('Anchor the bookshelf next to the door')).toBeOnTheScreen();

    const shelf = within(screen.getByTestId('rec-rec_01'));
    expect(shelf.getByText('Consider anchoring the bookshelf to the wall')).toBeOnTheScreen();
    expect(shelf.getByText('✓ Verified')).toBeOnTheScreen();
    expect(shelf.getByText(/Wall type and existing anchoring/)).toBeOnTheScreen();
    expect(shelf.getByText(/AFAD home earthquake preparedness.*link not verified yet/)).toBeOnTheScreen();
    expect(shelf.getByText(/Runs the same shake again if the bookshelf were anchored\./)).toBeOnTheScreen();

    // The TV has no verifier entry: never shown as verified.
    expect(within(screen.getByTestId('rec-rec_02')).getByText('– Not checked')).toBeOnTheScreen();
    expect(screen.getByText(/not a professional safety or structural assessment/)).toBeOnTheScreen();
  });

  it('Try this fix on the bookshelf compares, and Compare shows the door clear', async () => {
    const { compared } = await setup();
    await fireEvent.press(
      within(screen.getByTestId('rec-rec_01')).getByRole('button', { name: /Try this fix/ }),
    );
    await waitFor(() => expect(compared).toHaveLength(1));
    expect(compared[0].withInterventions.interventions).toEqual([{ type: 'anchor_assumed', objectId: 'obj_01' }]);

    await render(<Compare comparison={compared[0]} />);
    expect(screen.getByText(/run again if the bookshelf were anchored\. This is an assumption/)).toBeOnTheScreen();
    expect(screen.getByText('the door stays clear in this scenario.')).toBeOnTheScreen();
    expect(screen.getByText('Before')).toBeOnTheScreen();
    expect(screen.getByText('After')).toBeOnTheScreen();
  });

  it('explains when a fix has no demo run', async () => {
    const { compared } = await setup();
    await fireEvent.press(
      within(screen.getByTestId('rec-rec_02')).getByRole('button', { name: /Try this fix/ }),
    );
    expect(await screen.findByText(/no recorded run in demo mode/)).toBeOnTheScreen();
    expect(compared).toHaveLength(0);
  });

  it('asks the agent and shows the demo answer with its badge and disclaimer', async () => {
    await setup();
    await fireEvent.changeText(screen.getByLabelText('Your question for the safety agent'), 'Is the bed safe?');
    await fireEvent.press(screen.getByRole('button', { name: 'Ask' }));
    const answer = within(await screen.findByTestId('agent-answer'));
    expect(answer.getByText('◇ Demo')).toBeOnTheScreen();
    expect(answer.getByText(/Demo mode: the safety agent is offline/)).toBeOnTheScreen();
    expect(answer.getByText(/not a professional safety/)).toBeOnTheScreen();
  });

  it('shows an error with retry when the analysis fails', async () => {
    const api = new MockSafeTwinApi();
    let fail = true;
    const real = api.getAgentAnalysis.bind(api);
    api.getAgentAnalysis = (i) => (fail ? Promise.reject(new Error('agent offline')) : real(i));
    await render(<Recommendations api={api} onCompare={() => {}} />);
    expect(await screen.findByText('agent offline')).toBeOnTheScreen();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: recCopy.retry }));
    expect(await screen.findByText(recCopy.title)).toBeOnTheScreen();
  });
});

describe('Recommendations with the run from Simulate', () => {
  it('explains the given run without re-running it', async () => {
    const api = new MockSafeTwinApi();
    const run = await api.runModule('earthquake', fixtures.runRequestMujoco);
    const spy = jest.spyOn(api, 'runModule');
    await render(<Recommendations api={api} run={run} onCompare={() => {}} />);
    expect(await screen.findByText(recCopy.title)).toBeOnTheScreen();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('Compare replay (#91)', () => {
  it('toggles the 3D replay between the baseline and the assumed fix', async () => {
    const api = new MockSafeTwinApi();
    const cmp = await api.compare('earthquake', {
      ...fixtures.runRequestMujoco,
      interventions: [{ type: 'anchor_assumed', objectId: 'obj_01' }],
    });
    await render(<Compare comparison={cmp} api={api} sessionId="sess_x" />);
    expect(screen.getByTestId('player')).toHaveTextContent(`sess_x:${cmp.baseline.runId}`);
    await fireEvent.press(screen.getByRole('radio', { name: 'After (assumed fix)' }));
    expect(screen.getByTestId('player')).toHaveTextContent(`sess_x:${cmp.withInterventions.runId}`);
  });

  it('has no replay without a session', async () => {
    await render(<Compare comparison={fixtures.compareMujoco} />);
    expect(screen.queryByTestId('player')).toBeNull();
  });
});
