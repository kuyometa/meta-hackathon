import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { demoV3 } from '../../api/demoV3';
import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ComparisonResult } from '../../api/types';
import { Compare } from '../CompareScreen';
import { Recommendations, recCopy } from '../RecommendationsScreen';

/** Either advice title (#190): Glimmer's ideas on Glimmer's advice, else What to fix first. */
const ADVICE_TITLE = new RegExp(`^(${recCopy.title}|${recCopy.ruleTitle})\\.$`);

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
  // The synthetic room's request: these tests pin the legacy fixtures; demo-v2 has its own below.
  await render(<Recommendations api={api} request={fixtures.runRequestMujoco} onCompare={(c) => compared.push(c)} />);
  await screen.findByRole('header', { name: ADVICE_TITLE });
  return { api, compared };
}

describe('Recommendations (mock API)', () => {
  it('shows the analysis with verification badges and no source or engine labels', async () => {
    await setup();
    expect(screen.queryByTestId('agent-badges')).toBeNull();
    expect(screen.queryByText('⚙ MuJoCo')).toBeNull();
    expect(screen.getByText('Anchor the bookshelf next to the door')).toBeOnTheScreen();
    // Demo advice is not from Glimmer: marked Rule-based; the quiet credit line is there.
    expect(screen.getByTestId('rule-based')).toHaveTextContent('Rule-based');
    expect(screen.getByTestId('credit-line')).toHaveTextContent('Muse Glimmer · SAM 3D · MuJoCo');
    // The disclaimer from the data renders without an em dash.
    const disclaimer = screen.getAllByText(/^Prevention awareness tool/).at(-1)!;
    expect(disclaimer).toHaveTextContent(/^Prevention awareness tool, not a professional/);
    expect(screen.queryByText(/[—–]/)).toBeNull();
    // The source line, from the server fixture's placeholder title (#144).
    expect(screen.getAllByText('Source: AFAD home earthquake preparedness guidance').length).toBeGreaterThan(0);
    expect(screen.queryByText(/placeholder/i)).toBeNull();

    const shelf = within(screen.getByTestId('rec-rec_01'));
    expect(shelf.getByText('Consider anchoring the bookshelf to the wall')).toBeOnTheScreen();
    expect(shelf.getByText('✓ Verified')).toBeOnTheScreen();
    expect(shelf.getByText(/Wall type and existing anchoring/)).toBeOnTheScreen();
    expect(shelf.getByText('Source: AFAD home earthquake preparedness guidance')).toBeOnTheScreen();
    expect(shelf.getByText(/Runs the same shake again if the bookshelf were anchored\./)).toBeOnTheScreen();

    // The TV has no verifier entry: never shown as verified.
    expect(within(screen.getByTestId('rec-rec_02')).getByText('○ Not checked')).toBeOnTheScreen();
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

  it('rule-based advice is titled What to fix first, never with Glimmer\'s name (#190)', async () => {
    await setup();
    expect(screen.getByRole('header', { name: `${recCopy.ruleTitle}.` })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: `${recCopy.title}.` })).toBeNull();
    expect(screen.queryByTestId('glimmer-credit')).toBeNull();
    expect(screen.getByTestId('rule-based')).toBeOnTheScreen();
  });

  it('asks the agent and shows the demo answer, marked Rule-based, with its disclaimer', async () => {
    await setup();
    await fireEvent.changeText(screen.getByLabelText('Your question for the safety agent'), 'Is the bed safe?');
    await fireEvent.press(screen.getByRole('button', { name: 'Ask' }));
    const answer = within(await screen.findByTestId('agent-answer'));
    expect(answer.queryByText('◇ Demo')).toBeNull();
    expect(answer.getByText('Rule-based')).toBeOnTheScreen();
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
    expect(await screen.findByRole('header', { name: ADVICE_TITLE })).toBeOnTheScreen();
  });
});

describe('Recommendations with the run from Simulate', () => {
  it('explains the given run without re-running it', async () => {
    const api = new MockSafeTwinApi();
    const run = await api.runModule('earthquake', fixtures.runRequestMujoco);
    const spy = jest.spyOn(api, 'runModule');
    await render(<Recommendations api={api} run={run} onCompare={() => {}} />);
    expect(await screen.findByRole('header', { name: ADVICE_TITLE })).toBeOnTheScreen();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('Compare replay (#91)', () => {
  it('opens on the assumed fix (the fix moment, #129) and toggles back to the baseline', async () => {
    const api = new MockSafeTwinApi();
    const cmp = await api.compare('earthquake', demoV3.requests.anchorBookshelf);
    await render(<Compare comparison={cmp} api={api} sessionId={demoV3.sessionId} />);
    expect(screen.getByRole('radio', { name: 'After (assumed fix)' })).toBeChecked();
    expect(screen.getByTestId('player')).toHaveTextContent(`${demoV3.sessionId}:${cmp.withInterventions.runId}`);
    // The strip: words, not colour only, and still an assumption.
    expect(screen.getByLabelText('Door: blocked before, clear with the assumed fix')).toBeOnTheScreen();
    expect(screen.getByText(/run again if the bookshelf were anchored\. This is an assumption/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Before' }));
    expect(screen.getByTestId('player')).toHaveTextContent(`${demoV3.sessionId}:${cmp.baseline.runId}`);
  });

  it('has no replay without a session', async () => {
    await render(<Compare comparison={fixtures.compareMujoco} />);
    expect(screen.queryByTestId('player')).toBeNull();
  });
});

describe('Recommendations on the demo-v3 room (#155)', () => {
  async function demoSetup() {
    const compared: ComparisonResult[] = [];
    await render(<Recommendations api={new MockSafeTwinApi()} onCompare={(c) => compared.push(c)} />);
    await screen.findByRole('header', { name: ADVICE_TITLE });
    return compared;
  }

  it('defaults to the demo room: Muse Glimmer\'s recorded advice on the Violent run, no Rule-based note (#161)', async () => {
    await demoSetup();
    expect(screen.queryByTestId('rule-based')).toBeNull();
    expect(screen.getByTestId('credit-line')).toBeOnTheScreen();
    // No source or engine labels on Agent (the human, #141); verification stays.
    expect(screen.queryByTestId('agent-badges')).toBeNull();
    expect(screen.queryByText('◐ Cached run')).toBeNull();
    // Offline source line (#144).
    expect(screen.getAllByText('Source: AFAD home earthquake preparedness guidance').length).toBeGreaterThan(0);
    expect(screen.queryByText(/placeholder/i)).toBeNull();
    // Glimmer's ideas (#190): Glimmer's name in the title and a quiet credit only on its advice.
    expect(screen.getByRole('header', { name: `${recCopy.title}.` })).toBeOnTheScreen();
    expect(screen.getByTestId('glimmer-credit')).toHaveTextContent('Muse Glimmer');
    const tags = screen.getAllByText(/^(High|Medium|Low) ·$/).map((t) => String(t.props.children[0]));
    const rank = { High: 0, Medium: 1, Low: 2 } as Record<string, number>;
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.map((t) => rank[t])).toEqual([...tags.map((t) => rank[t])].sort((x, y) => x - y));
    expect(screen.getByText('Anchor the bookshelf')).toBeOnTheScreen();
    expect(screen.getByText('Keep exit clear')).toBeOnTheScreen();
    expect(screen.getByText('Move the skateboard')).toBeOnTheScreen();
    expect(screen.queryByText(/—|–/)).toBeNull();
    expect(within(screen.getByTestId('rec-rec_01')).getByText('✓ Verified')).toBeOnTheScreen();
  });

  it('Try this fix on the bookshelf → the recorded anchor-bookshelf compare (door clear)', async () => {
    const compared = await demoSetup();
    await fireEvent.press(within(screen.getByTestId('rec-rec_01')).getByRole('button', { name: /Try this fix/ }));
    await waitFor(() => expect(compared).toHaveLength(1));
    expect(compared[0].withInterventions.runId).toBe(demoV3.runs.anchorBookshelf.runId);
    expect(compared[0].diff.blockedRoutesAfter).toEqual([]);
  });

  it('Try all fixes → the recorded "fixed" compare, with the skateboard’s recorded spot', async () => {
    const api = new MockSafeTwinApi();
    const spy = jest.spyOn(api, 'compare');
    const compared: ComparisonResult[] = [];
    await render(<Recommendations api={api} onCompare={(c) => compared.push(c)} />);
    await screen.findByRole('header', { name: ADVICE_TITLE });
    expect(screen.getByText(/Runs the same shake again if the bookshelf were anchored, if the skateboard were moved, if the office chair were anchored\./)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /^Try all fixes/ }));
    await waitFor(() => expect(compared).toHaveLength(1));
    expect(spy.mock.calls[0][1].interventions).toEqual(demoV3.requests.fixed.interventions);
    expect(compared[0].withInterventions.runId).toBe(demoV3.runs.fixed.runId);
  });

  it('a stop without a recording (Strong) keeps the rule-based advice with its note (#161)', async () => {
    const strong = demoV3.levelFor('shake_training_mmi6_v1')!;
    await render(<Recommendations api={new MockSafeTwinApi()} request={strong.requests.baseline} run={strong.runs.baseline} onCompare={() => {}} />);
    expect(await screen.findByText('Nothing serious moved at this strength')).toBeOnTheScreen();
    expect(screen.getByTestId('rule-based')).toBeOnTheScreen();
  });

  it('only recorded fixes offer Try this fix, so no "not recorded" message can appear (#155)', async () => {
    await demoSetup();
    expect(within(screen.getByTestId('rec-rec_01')).getByRole('button', { name: /Try this fix/ })).toBeOnTheScreen();
    expect(within(screen.getByTestId('rec-rec_02')).queryByRole('button', { name: /Try this fix/ })).toBeNull();
    expect(within(screen.getByTestId('rec-rec_03')).queryByRole('button', { name: /Try this fix/ })).toBeNull();
    expect(screen.queryByText(/not recorded|no recorded run/i)).toBeNull();
  });

  it('explains the run it is given: a Severe run gets Severe advice, and its fixes compare at Severe', async () => {
    const severe = demoV3.levelFor('shake_training_mmi8_v1')!;
    const compared: ComparisonResult[] = [];
    await render(
      <Recommendations
        api={new MockSafeTwinApi()}
        request={severe.requests.baseline}
        run={severe.runs.baseline}
        onCompare={(c) => compared.push(c)}
      />,
    );
    expect(await screen.findByText('Anchor tall storage')).toBeOnTheScreen();
    // Glimmer's bare "." uncertainty is hidden, not shown as "Uncertainty: .".
    expect(within(screen.getByTestId('rec-rec_02')).queryByText(/Uncertainty/)).toBeNull();
    expect(screen.queryByTestId('rule-based')).toBeNull();
    await fireEvent.press(within(screen.getByTestId('rec-rec_01')).getByRole('button', { name: /Try this fix/ }));
    await waitFor(() => expect(compared).toHaveLength(1));
    expect(compared[0].baseline.runId).toBe(severe.runs.baseline.runId);
    expect(compared[0].withInterventions.runId).toBe(severe.runs.anchorBookshelf.runId);
  });
});
