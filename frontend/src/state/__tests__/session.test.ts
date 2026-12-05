import { fixtures } from '../../api/fixtures';
import { EMPTY_SESSION, sessionReducers as r } from '../session';

const req = fixtures.runRequestMujoco;

describe('session store (#111)', () => {
  it('a new run drops the old analysis and fixes; the same run keeps them', () => {
    let s = r.run(EMPTY_SESSION, req, fixtures.runMujoco);
    s = r.analysis(s, fixtures.analysis, fixtures.runMujoco.runId);
    expect(s.analysis).not.toBeNull();
    expect(r.analysis(s, fixtures.analysis, 'other_run')).toBe(s);
    s = r.compare(s, fixtures.compareMujoco);
    expect(s.compares).toHaveLength(1);
    expect(r.run(s, req, fixtures.runMujoco).compares).toHaveLength(1);
    const next = r.run(s, req, fixtures.run);
    expect(next.analysis).toBeNull();
    expect(next.compares).toEqual([]);
  });

  it('the same fix tried twice is listed once', () => {
    let s = r.run(EMPTY_SESSION, req, fixtures.runMujoco);
    s = r.compare(s, fixtures.compareMujoco);
    s = r.compare(s, fixtures.compareMujoco);
    expect(s.compares).toHaveLength(1);
  });

  it('a compare alone sets its baseline as the run', () => {
    const s = r.compare(EMPTY_SESSION, fixtures.compareMujoco);
    expect(s.run?.runId).toBe(fixtures.compareMujoco.baseline.runId);
  });

  it('another room resets the run', () => {
    let s = r.twin(EMPTY_SESSION, fixtures.demoRoom);
    s = r.run(s, req, fixtures.runMujoco);
    expect(r.twin(s, fixtures.scannedRoom).run).toBeNull();
    expect(r.twin(s, fixtures.demoRoom).run).not.toBeNull();
  });
});

describe('marked as done (#119)', () => {
  it('toggles per run, undo removes it, a new run resets it', () => {
    let s = r.run(EMPTY_SESSION, req, fixtures.runMujoco);
    s = r.done(s, 'rec_01', fixtures.runMujoco.runId, true);
    expect(s.done).toEqual(['rec_01']);
    expect(r.done(s, 'rec_01', fixtures.runMujoco.runId, true)).toBe(s);
    expect(r.done(s, 'rec_02', 'another_run', true)).toBe(s);
    expect(r.done(s, 'rec_01', fixtures.runMujoco.runId, false).done).toEqual([]);
    expect(r.run(s, req, fixtures.runMujoco).done).toEqual(['rec_01']);
    expect(r.run(s, req, fixtures.run).done).toEqual([]);
  });
});
