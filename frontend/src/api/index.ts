// Entry point of the API layer (#12). The mode comes from EXPO_PUBLIC_API_MODE
// (default `mock`); `http` also needs EXPO_PUBLIC_API_BASE_URL (backend origin).

import { HttpSafeTwinApi } from './HttpSafeTwinApi';
import { MockSafeTwinApi } from './MockSafeTwinApi';
import type { ApiMode, SafeTwinApi } from './SafeTwinApi';

export { ApiError } from './errors';
export { fixtures } from './fixtures';
export { HttpSafeTwinApi, resolveApiUrl } from './HttpSafeTwinApi';
export { MockSafeTwinApi } from './MockSafeTwinApi';
export type * from './SafeTwinApi';
export type * from './types';

export interface ApiEnv {
  EXPO_PUBLIC_API_MODE?: string;
  EXPO_PUBLIC_API_BASE_URL?: string;
}

// Expo inlines EXPO_PUBLIC_* only for literal `process.env.NAME` reads.
function readEnv(): ApiEnv {
  return {
    EXPO_PUBLIC_API_MODE: process.env.EXPO_PUBLIC_API_MODE,
    EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
  };
}

export function apiModeFrom(env: ApiEnv): ApiMode {
  return env.EXPO_PUBLIC_API_MODE?.trim().toLowerCase() === 'http' ? 'http' : 'mock';
}

/**
 * Builds the client for the configured mode. `http` without a base URL falls back to
 * the mock (with a warning), so the app always runs on the demo fixtures.
 */
export function createSafeTwinApi(env: ApiEnv = readEnv()): SafeTwinApi {
  if (apiModeFrom(env) === 'http') {
    const baseUrl = env.EXPO_PUBLIC_API_BASE_URL?.trim();
    if (baseUrl) return new HttpSafeTwinApi({ baseUrl });
    console.warn('EXPO_PUBLIC_API_MODE=http needs EXPO_PUBLIC_API_BASE_URL; using the mock API.');
  }
  return new MockSafeTwinApi();
}
