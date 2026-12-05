import { fixtures } from '../../../api/fixtures';
import { plainDashes } from '../plainDashes';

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
});
