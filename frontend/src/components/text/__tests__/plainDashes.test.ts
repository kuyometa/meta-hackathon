import { demoV3 } from '../../../api/demoV3';
import { fixtures } from '../../../api/fixtures';
import { plainDashes, sourceLine, sourceTitle } from '../plainDashes';

describe('plainDashes (#141)', () => {
  it('turns a spaced em or en dash into a comma and any other into a hyphen', () => {
    expect(plainDashes('Prevention awareness tool — not a professional assessment.')).toBe(
      'Prevention awareness tool, not a professional assessment.',
    );
    expect(plainDashes('Demo data – no live model call was made.')).toBe('Demo data, no live model call was made.');
    expect(plainDashes('2–3 kg and pre—fix')).toBe('2-3 kg and pre-fix');
    expect(plainDashes('no dashes - here')).toBe('no dashes - here');
  });

  it('passes empty values through', () => {
    expect(plainDashes('')).toBe('');
    expect(plainDashes(null)).toBeNull();
    expect(plainDashes(undefined)).toBeUndefined();
  });

  it('cleans the real module disclaimer from the fixtures', () => {
    const disclaimer = fixtures.modules.modules[0].disclaimer;
    expect(disclaimer).toMatch(/—/);
    expect(plainDashes(disclaimer)).not.toMatch(/[—–]/);
  });

  it('drops a trailing placeholder note from source titles, offline and from the server fixture', () => {
    const offline = demoV3.analysisFor(undefined).sources[0];
    const server = fixtures.analysis.sources[0];
    expect(server.title).toMatch(/placeholder/i);
    for (const s of [offline, server]) {
      expect(sourceTitle(s.title)).toBe('AFAD home earthquake preparedness guidance');
      expect(`Source: ${sourceLine(s.title, s.publisher)}`).toBe('Source: AFAD home earthquake preparedness guidance');
    }
    expect(sourceTitle('Guide (PLACEHOLDER, check URL)')).toBe('Guide');
    expect(sourceTitle('Guide (2024 edition)')).toBe('Guide (2024 edition)');
    expect(sourceLine('Home safety guide', 'Red Cross')).toBe('Home safety guide (Red Cross)');
  });
});

describe('uncertaintyText (#161)', () => {
  it('hides empty, "." and "none"; capitalises a bare level; keeps sentences', () => {
    const { uncertaintyText } = jest.requireActual<typeof import('../plainDashes')>('../plainDashes');
    for (const t of ['', '.', ' none ', 'None.', null, undefined]) expect(uncertaintyText(t)).toBeNull();
    expect(uncertaintyText('low')).toBe('Low');
    expect(uncertaintyText('medium.')).toBe('Medium');
    expect(uncertaintyText('The tip risk for the bookshelf is uncertain.')).toBe('The tip risk for the bookshelf is uncertain.');
    expect(uncertaintyText('Wall type — unknown')).toBe('Wall type, unknown');
  });
});
