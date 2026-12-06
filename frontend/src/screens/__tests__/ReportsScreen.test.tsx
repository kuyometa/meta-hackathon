import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';

import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import { doneCopy } from '../../components/agent/RecommendationCard';
import { reportCopy } from '../../components/reports/reportModel';
import { SessionProvider, useSession } from '../../state/session';
import { Recommendations, recCopy } from '../RecommendationsScreen';
import { Reports } from '../ReportsScreen';

/** Either advice title (#190): Glimmer's ideas on Glimmer's advice, else What to fix first. */
const ADVICE_TITLE = new RegExp(`^(${recCopy.title}|${recCopy.ruleTitle})\\.$`);

jest.mock('../../components/simulate/LazyPlayer', () => ({ LazyPlayer: () => null }));

/** Agent then Reports, sharing one store, like the tabs do. */
function Harness() {
  const session = useSession();
  const [tab, setTab] = useState<'agent' | 'reports'>('agent');
  const api = useMemo(() => new MockSafeTwinApi(), []);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setTab('reports')}>
        <Text>open reports</Text>
      </Pressable>
      {tab === 'agent' ? (
        <Recommendations api={api} request={fixtures.runRequestMujoco} onCompare={() => {}} />
      ) : (
        <Reports session={session} onSimulate={() => {}} />
      )}
    </>
  );
}

describe('Reports (mock API)', () => {
  it('empty: asks for a simulation and links to Simulate', async () => {
    const onSimulate = jest.fn();
    await render(<Reports session={{ twin: null, request: null, run: null, analysis: null, compares: [], done: [] }} onSimulate={onSimulate} />);
    expect(screen.getByText(reportCopy.empty)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: reportCopy.toSimulate }));
    expect(onSimulate).toHaveBeenCalled();
  });

  it('run → hazards (bookshelf tip, blocked door) → tried fix clears the door → sources', async () => {
    await render(
      <SessionProvider>
        <Harness />
      </SessionProvider>,
    );
    await screen.findByRole('header', { name: ADVICE_TITLE });
    await fireEvent.press(within(screen.getByTestId('rec-rec_01')).getByRole('button', { name: /Try this fix/ }));
    await waitFor(() => expect(screen.queryByText(/Comparing|…/)).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'open reports' }));

    // Room
    expect(screen.getByText('Living room (demo)')).toBeOnTheScreen();
    expect(screen.getByText('7 objects')).toBeOnTheScreen();
    expect(screen.getByText('Door found in the photo')).toBeOnTheScreen();

    // Hazards, high first, with the verifier's badge
    const high = within(screen.getByTestId('hazards-high'));
    expect(high.getByText('Bookshelf tipped over at 2.5 s')).toBeOnTheScreen();
    expect(high.getByText(/^Bookshelf blocked the door/)).toBeOnTheScreen();
    expect(high.getAllByText('✓ Verified').length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('hazards-low')).getByText(/Dresser wobbled.*observed in this scenario/)).toBeOnTheScreen();

    // Fix tried
    const fix = within(await screen.findByTestId('fix'));
    expect(fix.getByText('If the bookshelf were anchored')).toBeOnTheScreen();
    expect(fix.getByText('The door: blocked → clear')).toBeOnTheScreen();
    expect(fix.getByText(/^No longer: Bookshelf tipped over/)).toBeOnTheScreen();

    // Sources
    expect(within(screen.getByTestId('report-source-detect')).getByText('Objects: recorded values')).toBeOnTheScreen();
    // No "Cached" or "Demo" labels (the human, #141); the engine is named in the label and
    // demo advice is marked "Rule-based", since it is not from Muse Glimmer.
    expect(within(screen.getByTestId('report-source-detect')).queryByText('◇ Demo')).toBeNull();
    expect(within(screen.getByTestId('report-source-engine')).getByText('Physics: MuJoCo')).toBeOnTheScreen();
    expect(within(screen.getByTestId('report-source-engine')).queryByText('◐ Saved run')).toBeNull();
    expect(within(screen.getByTestId('report-source-agent')).getByText('Rule-based')).toBeOnTheScreen();
    expect(screen.getByText(reportCopy.training)).toBeOnTheScreen();
  });

  it('the scanned room reports its SAM 3D meshes', async () => {
    const run = fixtures.scannedRunMujoco;
    await render(
      <Reports
        session={{ twin: fixtures.scannedRoom, request: null, run, analysis: null, compares: [], done: [] }}
        onSimulate={() => {}}
      />,
    );
    expect(screen.getByText(`3D models: SAM 3D (9 of 9)`)).toBeOnTheScreen();
    expect(screen.getByText('Objects: SAM 3')).toBeOnTheScreen();
    expect(screen.getByText('Not asked yet (Agent tab).')).toBeOnTheScreen();
    expect(screen.getByText(reportCopy.noFixes)).toBeOnTheScreen();
  });
});

describe('Mark as done (#119)', () => {
  it('toggle collapses the card with honest wording and Undo; Reports counts it apart from the results', async () => {
    await render(
      <SessionProvider>
        <Harness />
      </SessionProvider>,
    );
    await screen.findByRole('header', { name: ADVICE_TITLE });
    const card = within(screen.getByTestId('rec-rec_01'));
    const box = card.getByRole('checkbox', { name: 'Mark as done: Consider anchoring the bookshelf to the wall' });
    expect(box).not.toBeChecked();
    await fireEvent.press(box);

    const doneCard = within(screen.getByTestId('rec-rec_01'));
    expect(doneCard.getByText('✓ Consider anchoring the bookshelf to the wall')).toBeOnTheScreen();
    expect(doneCard.getByText(doneCopy.mine)).toBeOnTheScreen();
    expect(doneCard.queryByText(/hazard is gone|fixed|safe now/i)).toBeNull();
    expect(doneCard.getByRole('button', { name: /^See the effect: compare if the bookshelf were anchored/ })).toBeOnTheScreen();

    // Undo, then mark again
    await fireEvent.press(doneCard.getByRole('button', { name: /^Undo/ }));
    await fireEvent.press(within(screen.getByTestId('rec-rec_01')).getByRole('checkbox', { name: /^Mark as done/ }));

    await fireEvent.press(screen.getByRole('button', { name: 'open reports' }));
    expect(screen.getByText('Your progress: 1 of 2 done')).toBeOnTheScreen();
    expect(screen.getByLabelText('Consider anchoring the bookshelf to the wall: marked as done')).toBeOnTheScreen();
    expect(screen.getByLabelText('Consider securing the TV to the stand or wall: not done yet')).toBeOnTheScreen();
    expect(screen.getByText(reportCopy.progressNote)).toBeOnTheScreen();
    // The engine results stay as they were.
    expect(within(screen.getByTestId('hazards-high')).getByText(/^Bookshelf tipped over/)).toBeOnTheScreen();
  });
});
