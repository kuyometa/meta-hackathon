import { render, screen } from '@testing-library/react-native';

import { fixtures } from '../../../api/fixtures';
import { MockSafeTwinApi } from '../../../api/MockSafeTwinApi';
import type { ComparisonResult } from '../../../api/types';
import { CompareRuns } from '../CompareRuns';
import { eventSentence, outcomeSentence } from '../resultCopy';
import { RunResults } from '../RunResults';

const names: Record<string, string> = Object.fromEntries([
  ...fixtures.demoRoom.objects.map((o) => [o.id, o.displayName]),
  ['door_01', 'the door'],
]);
const nameOf = (id: string) => names[id] ?? id;

describe('result wording', () => {
  it('marks uncertain outcomes as observed in this scenario', () => {
    const e = { objectId: 'obj_01', event: 'tip', timeSec: 2.51, severity: 'high', evidence: 'engine_observed' } as const;
    expect(eventSentence(e, nameOf, 'agree')).toBe('Bookshelf tipped over at 2.5 s');
    expect(eventSentence(e, nameOf, 'uncertain')).toBe(
      'Bookshelf tipped over at 2.5 s, observed in this scenario',
    );
    expect(
      eventSentence({ ...e, event: 'path_obstructed', targetId: 'door_01' }, nameOf),
    ).toBe('Bookshelf blocked the door at 2.5 s');
    expect(
      outcomeSentence(
        { objectId: 'obj_06', engine: 'no_tip', analytic: 'no_tip', massSensitivity: 'flips_at_-20%', status: 'uncertain' },
        nameOf,
      ),
    ).toBe('Dresser stayed upright, observed in this scenario');
  });
});

describe('RunResults on the MuJoCo fixture (mock API)', () => {
  it('shows engine, source and per-object verification with the input that matters', async () => {
    const api = new MockSafeTwinApi();
    const run = await api.runModule('earthquake', fixtures.runRequestMujoco);
    await render(<RunResults run={run} nameOf={nameOf} />);

    expect(screen.getByText('⚙ MuJoCo')).toBeOnTheScreen();
    expect(screen.getByText('◐ Saved run')).toBeOnTheScreen();
    expect(screen.getByText(/^Bookshelf tipped over/)).toBeOnTheScreen();
    expect(screen.getAllByText('✓ Verified').length).toBeGreaterThan(0);
    expect(screen.getByText(/^Dresser wobbled at .* s, observed in this scenario$/)).toBeOnTheScreen();
    expect(screen.getByText(/Depends on how full the drawers are/)).toBeOnTheScreen();
    // The TV has events but no verifier entry: shown as not checked, never as verified.
    expect(screen.queryAllByText('○ Not checked')).toHaveLength(0); // hidden (the human)
  });

  it('labels the physics_shake run as the simplified fallback, unchecked', async () => {
    await render(<RunResults run={fixtures.run} nameOf={nameOf} />);
    expect(screen.getByText('≈ Simplified fallback')).toBeOnTheScreen();
    expect(screen.getByText('◇ Recorded run')).toBeOnTheScreen();
    expect(screen.queryAllByText('○ Not checked')).toHaveLength(0); // hidden (the human)
  });
});

describe('CompareRuns', () => {
  it('shows verification for both runs and the cleared exit', async () => {
    const api = new MockSafeTwinApi();
    const req = fixtures.compareMujoco.withInterventions.interventions;
    const cmp = await api.compare('earthquake', { ...fixtures.runRequestMujoco, interventions: req });
    await render(<CompareRuns comparison={cmp} nameOf={nameOf} />);

    expect(screen.getByText('Before')).toBeOnTheScreen();
    expect(screen.getByText('After')).toBeOnTheScreen();
    expect(screen.queryByText('⚙ MuJoCo')).toBeNull(); // no engine/source labels on Compare (#141)
    expect(screen.getAllByText(/^Dresser wobbled .* observed in this scenario$/)).toHaveLength(2);
    expect(screen.getAllByText(/Depends on how full the drawers are/)).toHaveLength(2);
    expect(screen.getByText('the door stays clear in this scenario.')).toBeOnTheScreen();
    expect(screen.getByTestId('credit-line')).toHaveTextContent('Muse Glimmer · SAM 3D · MuJoCo');
  });

  it('lists verification status changes', async () => {
    const cmp: ComparisonResult = structuredClone(fixtures.compareMujoco);
    cmp.diff.verificationChanges = [{ objectId: 'obj_06', before: 'uncertain', after: 'agree' }];
    await render(<CompareRuns comparison={cmp} nameOf={nameOf} />);
    expect(screen.getByText('Dresser:')).toBeOnTheScreen();
    expect(screen.getByLabelText('changed to')).toBeOnTheScreen();
  });
});
