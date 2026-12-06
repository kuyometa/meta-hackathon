// Child Safety (beta) on the demo room (#168): rule checks, a still room, findings, advice.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { childSafety, childSafetyRequest } from '../../api/childSafety';
import { demoV3 } from '../../api/demoV3';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult } from '../../api/types';
import { simulateCopy } from '../../components/simulate/SimulateFlow';
import { stillWithFindings } from '../../viewer/runScene';
import { Recommendations } from '../RecommendationsScreen';
import { Simulate } from '../SimulateScreen';

jest.mock('../../components/simulate/LazyPlayer', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    LazyPlayer: ({ run, sessionId }: { run: { runId: string }; sessionId: string }) => (
      <Text testID="player">{`${sessionId}:${run.runId}`}</Text>
    ),
  };
});

describe('Child Safety (beta, #168)', () => {
  it('Simulate: pick Child Safety · Beta, no slider, Check room → findings and the still room', async () => {
    const handed: { request: ModuleRunRequest; run: ModuleRunResult }[] = [];
    await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={(request, run) => handed.push({ request, run })} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Child Safety · Beta' }));
    expect(screen.queryByRole('adjustable', { name: 'Shake intensity' })).toBeNull();
    expect(screen.getByText('Checks the room for a 3-year-old. Rule checks, no simulation.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.checkRoom }));
    const result = within(await screen.findByTestId('run-result'));
    expect(result.getByTestId('player')).toHaveTextContent(/:run_child_safety_demo_v3_baseline$/);
    const findings = within(result.getByTestId('child-findings'));
    for (const name of ['Bookshelf', 'Skateboard', 'Wooden chair', 'Armchair']) expect(findings.getByText(name)).toBeOnTheScreen();
    expect(findings.getByText(/1\.74 m tall and not anchored/)).toBeOnTheScreen();
    expect(findings.getAllByText('Medium')).toHaveLength(3);
    expect(screen.queryByText(/—|–|Cached|Demo/)).toBeNull();
    await fireEvent.press(result.getByRole('button', { name: simulateCopy.seeWhatHelps }));
    expect(handed[0].request).toEqual(childSafety.requests.baseline);
    expect(handed[0].run.moduleId).toBe('child_safety');
  });

  it('switching back to Earthquake brings the slider and the shake back unchanged', async () => {
    await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Child Safety · Beta' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Earthquake' }));
    expect(screen.getByRole('adjustable', { name: 'Shake intensity' })).toHaveAccessibilityValue({ text: 'Violent' });
    expect(screen.getByRole('button', { name: simulateCopy.run })).toBeOnTheScreen();
  });

  it('the request equals the recorded one; the Mock serves the room as is and with every fix', async () => {
    const api = new MockSafeTwinApi();
    expect(childSafetyRequest(demoV3.sessionId)).toEqual(childSafety.requests.baseline);
    expect((await api.runModule('child_safety', childSafety.requests.baseline)).findings).toHaveLength(4);
    expect((await api.runModule('child_safety', childSafety.requests.fixed)).findings).toHaveLength(0);
  });

  it('the still room marks the four findings, high red and medium amber, from the start', () => {
    const poses = stillWithFindings(childSafety.runs.baseline);
    expect(poses.tracks).toEqual([]);
    expect(poses.markers).toEqual([
      expect.objectContaining({ objectId: 'obj_01', severity: 'high', timeSec: 0 }),
      expect.objectContaining({ objectId: 'obj_10', severity: 'medium', timeSec: 0 }),
      expect.objectContaining({ objectId: 'obj_04', severity: 'medium', timeSec: 0 }),
      expect.objectContaining({ objectId: 'obj_05', severity: 'medium', timeSec: 0 }),
    ]);
  });

  it('See what helps: rule-based advice with its note, no earthquake fixes or compares', async () => {
    const api = new MockSafeTwinApi();
    const compare = jest.spyOn(api, 'compare');
    await render(
      <Recommendations api={api} request={childSafety.requests.baseline} run={childSafety.runs.baseline} onCompare={() => {}} />,
    );
    expect(await screen.findByText('Anchor the bookshelf and keep climbable things away from the window')).toBeOnTheScreen();
    expect(screen.getByTestId('rule-based')).toBeOnTheScreen();
    expect(screen.getByText('Anchor the bookshelf to the wall')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Try this fix|Try all fixes/ })).toBeNull();
    expect(screen.queryByText(/—|–|Cached/)).toBeNull();
    await waitFor(() => expect(compare).not.toHaveBeenCalled());
  });
});
