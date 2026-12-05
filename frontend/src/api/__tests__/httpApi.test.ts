import { ApiError } from '../errors';
import { fixtures } from '../fixtures';
import { HttpSafeTwinApi, resolveApiUrl } from '../HttpSafeTwinApi';

type Call = { url: string; init: RequestInit };

function fakeFetch(responses: { status?: number; body: unknown }[]) {
  const calls: Call[] = [];
  const impl = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('unexpected request');
    return {
      ok: (next.status ?? 200) < 400,
      status: next.status ?? 200,
      json: async () => next.body,
    } as Response;
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

const BASE = 'http://192.168.1.20:8000/';

describe('HttpSafeTwinApi', () => {
  it('resolves contract URLs against the API base', () => {
    expect(resolveApiUrl(BASE, 'rooms/sess_demo_01/assets')).toBe(
      'http://192.168.1.20:8000/api/v1/rooms/sess_demo_01/assets',
    );
    expect(resolveApiUrl(BASE, '/api/v1/assets/ast_1')).toBe(
      'http://192.168.1.20:8000/api/v1/assets/ast_1',
    );
    expect(resolveApiUrl(BASE, 'https://cdn.example/x.glb')).toBe('https://cdn.example/x.glb');
  });

  it('POSTs a run as JSON and returns the result', async () => {
    const { impl, calls } = fakeFetch([{ body: fixtures.runMujoco }]);
    const api = new HttpSafeTwinApi({ baseUrl: BASE, fetchImpl: impl });
    const run = await api.runModule('earthquake', fixtures.runRequestMujoco);
    expect(run.runId).toBe(fixtures.runMujoco.runId);
    expect(calls[0].url).toBe('http://192.168.1.20:8000/api/v1/modules/earthquake/run');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(calls[0].init.body as string)).toEqual(fixtures.runRequestMujoco);
  });

  it('unwraps the module list and PUTs the twin', async () => {
    const { impl, calls } = fakeFetch([{ body: fixtures.modules }, { body: fixtures.demoRoom }]);
    const api = new HttpSafeTwinApi({ baseUrl: BASE, fetchImpl: impl });
    expect((await api.listModules())[0].id).toBe('earthquake');
    await api.saveTwin(fixtures.demoRoom);
    expect(calls[1].init.method).toBe('PUT');
    expect(calls[1].url).toMatch(/\/api\/v1\/rooms\/sess_demo_01$/);
  });

  it('turns the error envelope into an ApiError', async () => {
    const envelope = {
      error: {
        code: 'provider_timeout',
        message: 'Model timed out',
        retryable: true,
        fallbackAvailable: true,
        requestId: 'req_1',
      },
    };
    const { impl } = fakeFetch([{ status: 504, body: envelope }]);
    const api = new HttpSafeTwinApi({ baseUrl: BASE, fetchImpl: impl });
    const err = await api.listModules().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'provider_timeout', status: 504, requestId: 'req_1' });
  });

  it('reports a network failure as retryable with a fallback', async () => {
    const impl = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const api = new HttpSafeTwinApi({ baseUrl: BASE, fetchImpl: impl });
    await expect(api.listModules()).rejects.toMatchObject({
      code: 'network_error',
      retryable: true,
      fallbackAvailable: true,
    });
  });

  it('polls the reconstruction job until it is done', async () => {
    const { impl, calls } = fakeFetch([
      { status: 202, body: fixtures.jobRunning },
      { body: fixtures.jobRunning },
      { body: fixtures.jobDone },
    ]);
    const api = new HttpSafeTwinApi({ baseUrl: BASE, fetchImpl: impl, pollIntervalMs: 1 });
    const progress: string[] = [];
    const room = await api.reconstructObjects({
      sessionId: 'sess_demo_01',
      onProgress: (j) => progress.push(j.status),
    });
    expect(room.sessionId).toBe('sess_demo_01');
    expect(progress).toEqual(['running', 'running', 'done']);
    expect(calls[1].url).toMatch(/\/api\/v1\/jobs\/job_/);
  });

  it('sends useDemo when there is no photo', async () => {
    const { impl, calls } = fakeFetch([{ body: fixtures.roomAnalysis }]);
    const api = new HttpSafeTwinApi({ baseUrl: BASE, fetchImpl: impl });
    await api.analyzeRoom({ useDemo: true });
    expect(calls[0].init.body).toBeInstanceOf(FormData);
    expect(calls[0].init.headers).toBeUndefined();
  });
});
