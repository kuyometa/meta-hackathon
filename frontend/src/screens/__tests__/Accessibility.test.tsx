// Accessibility (beta) on the demo room (#178): the same rule-check pattern as Child Safety.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { accessibility, accessibilityRequest } from '../../api/accessibility';
import { demoV3 } from '../../api/demoV3';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult } from '../../api/types';
import { accessibilitySteps, childCheckTiming, simulateCopy } from '../../components/simulate/SimulateFlow';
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

describe('Accessibility (beta, #178)', () => {
  beforeAll(() => {
    childCheckTiming.stepMs = 0;
  });

  it('Simulate: Wheelchair Accessibility (no Beta), no inputs, Check room → findings worst first and the still room', async () => {
    const handed: { request: ModuleRunRequest; run: ModuleRunResult }[] = [];
    await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={(request, run) => handed.push({ request, run })} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Wheelchair Accessibility' }));
    expect(screen.queryByRole('adjustable')).toBeNull();
    // No questions: straight to the check, played step by step (#190).
    expect(screen.queryByTestId('questions')).toBeNull();
    const result = within(await screen.findByTestId('run-result'));
    expect(result.getByTestId('player')).toHaveTextContent(new RegExp(`:${accessibility.runs.baseline.runId}$`));
    const findings = within(result.getByTestId('rule-findings'));
    expect(findings.getByText('What to fix for a wheelchair user')).toBeOnTheScreen();
    expect(findings.getAllByText('Medium')).toHaveLength(2);
    expect(findings.getByText('Low')).toBeOnTheScreen();
    expect(findings.getByText(/1\.13 m of clear floor in front of the door/)).toBeOnTheScreen();
    expect(screen.queryByText(/—|–|Cached|Demo/)).toBeNull();
    expect(result.queryByText(/simulat/i)).toBeNull();
    await fireEvent.press(result.getByRole('button', { name: simulateCopy.seeWhatHelps }));
    expect(handed[0].request).toEqual(accessibility.requests.baseline);
    expect(handed[0].run.moduleId).toBe('accessibility');
  });

  it('the seven steps are the issue\'s, in order', () => {
    expect(accessibilitySteps).toEqual([
      'Reading the confirmed furniture sizes',
      'Checking the door and the space in front of it',
      'Checking room to pull up to the desk and the bed',
      'Checking turning space',
      'Checking what is out of reach from a seat',
      'Finding a wheelchair route from the door',
      'Marking what to fix',
    ]);
  });

  it('the request equals the recorded one; the Mock serves the room as is and with the fixes', async () => {
    const api = new MockSafeTwinApi();
    expect(accessibilityRequest(demoV3.sessionId)).toEqual(accessibility.requests.baseline);
    expect((await api.runModule('accessibility', accessibility.requests.baseline)).findings).toHaveLength(3);
    const fixed = await api.runModule('accessibility', accessibility.requests.fixed);
    expect(fixed.findings.map((f) => f.objectId)).toEqual(['obj_01']);
  });

  it('the still room marks medium amber first, then the low one quieter', () => {
    const markers = stillWithFindings(accessibility.runs.baseline).markers!;
    expect(markers.map((m) => [m.objectId, m.severity])).toEqual([
      ['obj_03', 'medium'],
      ['obj_06', 'medium'],
      ['obj_01', 'note'],
    ]);
  });

  it('draws the wheelchair routes: the bed clear, the desk blocked; both clear after the fixes', () => {
    const base = stillWithFindings(accessibility.runs.baseline).routes!;
    expect(base.map((r) => [r.id, r.status, r.widthM])).toEqual([
      ['route_bed', 'clear', 0.9],
      ['route_desk', 'blocked', 0.9],
    ]);
    expect(base[0].points[0]).toEqual([1.5, 1.05]); // the engine's points (#179 5d07f59)
    expect(stillWithFindings(accessibility.runs.fixed).routes!.every((r) => r.status === 'clear')).toBe(true);
    // Earthquake and Child Safety runs have no routes.
    expect(stillWithFindings(demoV3.runs.baseline).routes).toBeUndefined();
  });

  it('See what helps: rule-based advice with its note, no compares', async () => {
    const api = new MockSafeTwinApi();
    const compare = jest.spyOn(api, 'compare');
    await render(
      <Recommendations api={api} request={accessibility.requests.baseline} run={accessibility.runs.baseline} onCompare={() => {}} />,
    );
    expect(await screen.findByText('Clear the space in front of the door and along the desk')).toBeOnTheScreen();
    expect(screen.getByTestId('rule-based')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Try this fix|Try all fixes/ })).toBeNull();
    await waitFor(() => expect(compare).not.toHaveBeenCalled());
  });

  it('Earthquake is unchanged next to it', async () => {
    await render(<Simulate api={new MockSafeTwinApi()} onSeeWhatHelps={() => {}} />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Wheelchair Accessibility' }));
    await screen.findByTestId('run-result');
    await fireEvent.press(screen.getByRole('button', { name: simulateCopy.another }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Earthquake' }));
    expect(screen.getByRole('adjustable', { name: 'Shake intensity' })).toHaveAccessibilityValue({ text: 'Violent' });
  });
});
