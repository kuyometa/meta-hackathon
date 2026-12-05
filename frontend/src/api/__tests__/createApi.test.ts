import { apiModeFrom, createSafeTwinApi } from '..';

describe('API mode (EXPO_PUBLIC_API_MODE)', () => {
  it('defaults to mock', () => {
    expect(apiModeFrom({})).toBe('mock');
    expect(apiModeFrom({ EXPO_PUBLIC_API_MODE: 'something' })).toBe('mock');
    expect(createSafeTwinApi({}).mode).toBe('mock');
  });

  it('uses http with a base URL', () => {
    const api = createSafeTwinApi({
      EXPO_PUBLIC_API_MODE: 'HTTP',
      EXPO_PUBLIC_API_BASE_URL: 'http://10.0.0.2:8000',
    });
    expect(api.mode).toBe('http');
  });

  it('falls back to mock when http has no base URL', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createSafeTwinApi({ EXPO_PUBLIC_API_MODE: 'http' }).mode).toBe('mock');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
