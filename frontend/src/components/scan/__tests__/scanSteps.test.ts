import { ApiError } from '../../../api/errors';
import { fixtures } from '../../../api/fixtures';
import { scanErrorKind, stepViews } from '../scanSteps';

const err = (status: number | null, code: string, retryable = false) =>
  new ApiError({ code, message: code, retryable, fallbackAvailable: false }, status);

describe('scan steps', () => {
  it('detection done with its source, 3D active while the job runs', () => {
    const v = stepViews('demo', fixtures.jobRunning);
    expect(v.map((s) => s.state)).toEqual(['done', 'active', 'waiting']);
    expect(v[0].source).toBe('demo');
    expect(v[1].source).toBe('live');
    expect(v[2].source).toBeNull();
  });

  it('placing = making it life-size; done = all done with the job source', () => {
    expect(stepViews('demo', { ...fixtures.jobRunning, stage: 'placing' }).map((s) => s.state)).toEqual([
      'done',
      'done',
      'active',
    ]);
    const done = stepViews('demo', fixtures.jobDone);
    expect(done.map((s) => s.state)).toEqual(['done', 'done', 'done']);
    expect(done[2].source).toBe('cached');
  });

  it('classifies errors: 422 → demo room, network → retry / offline', () => {
    expect(scanErrorKind(err(422, 'no_image'))).toBe('no_photo');
    expect(scanErrorKind(err(null, 'network_error', true))).toBe('offline');
    expect(scanErrorKind(err(null, 'timeout', true))).toBe('offline');
    expect(scanErrorKind(err(500, 'reconstruction_failed'))).toBe('other');
  });
});
