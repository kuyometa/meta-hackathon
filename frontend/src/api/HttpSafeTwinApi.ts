// SafeTwinApi over HTTP (contracts/openapi.yaml, API v1). Same shapes as the mock.
// Every failure becomes an ApiError, so screens can offer the demo/fallback path.

import { ApiError } from './errors';
import type { AnalyzeRoomInput, ReconstructInput, SafeTwinApi } from './SafeTwinApi';
import type {
  AgentAnalyzeRequest,
  AgentAnswer,
  AgentAskRequest,
  ComparisonResult,
  ErrorEnvelope,
  ModuleId,
  ModuleList,
  ModuleRunRequest,
  ModuleRunResult,
  PosesDocument,
  ReconstructionJob,
  RoomAnalysis,
  RoomAssets,
  RoomSession,
  SafetyAnalysis,
  SafetyModuleSummary,
  SessionId,
} from './types';

const API_PREFIX = '/api/v1/';

export interface HttpOptions {
  /** Backend origin, e.g. http://192.168.1.20:8000 (no /api/v1). */
  baseUrl: string;
  fetchImpl?: typeof fetch;
  /** Per-request timeout. Default 20 s (above the 15–25 s model timeouts' lower end). */
  timeoutMs?: number;
  /** Reconstruction job polling. */
  pollIntervalMs?: number;
  reconstructTimeoutMs?: number;
}

/**
 * Resolves a contract URL (asset.url, keyframesUrl, meshesUrl). Absolute URLs stay;
 * `/…` is relative to the origin; anything else is relative to `<origin>/api/v1/`.
 */
export function resolveApiUrl(baseUrl: string, url: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  const origin = baseUrl.replace(/\/+$/, '');
  if (url.startsWith('/')) return origin + url;
  return origin + API_PREFIX + url;
}

function localError(code: string, message: string, retryable: boolean): ApiError {
  return new ApiError({ code, message, retryable, fallbackAvailable: true }, null);
}

export class HttpSafeTwinApi implements SafeTwinApi {
  readonly mode = 'http' as const;
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly reconstructTimeoutMs: number;

  constructor(options: HttpOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 1_000;
    this.reconstructTimeoutMs = options.reconstructTimeoutMs ?? 180_000;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    let response: Response;
    try {
      response = await this.fetchImpl(resolveApiUrl(this.baseUrl, path), {
        method,
        headers: isForm || body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        throw localError('timeout', 'The server took too long to answer.', true);
      }
      throw localError('network_error', `Cannot reach the server: ${String(err)}`, true);
    } finally {
      clearTimeout(timer);
    }

    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      // handled below
    }
    if (!response.ok) {
      const envelope = json as Partial<ErrorEnvelope> | null;
      if (envelope?.error?.code) throw new ApiError(envelope.error, response.status);
      throw new ApiError(
        {
          code: `http_${response.status}`,
          message: `Request failed (${response.status})`,
          retryable: response.status >= 500,
          fallbackAvailable: true,
        },
        response.status,
      );
    }
    if (json === null) throw localError('invalid_response', 'The server sent no JSON.', true);
    return json as T;
  }

  async analyzeRoom(input: AnalyzeRoomInput): Promise<RoomAnalysis> {
    const form = new FormData();
    if (input.imageUri && !input.useDemo) {
      // React Native's FormData takes a { uri, name, type } file descriptor.
      form.append('image', {
        uri: input.imageUri,
        name: 'room.jpg',
        type: 'image/jpeg',
      } as unknown as Blob);
    } else {
      form.append('useDemo', 'true');
    }
    if (input.sessionId) form.append('sessionId', input.sessionId);
    return this.request('POST', 'rooms/analyze', form);
  }

  async reconstructObjects(input: ReconstructInput): Promise<RoomSession> {
    const id = encodeURIComponent(input.sessionId);
    let job = await this.request<ReconstructionJob>('POST', `rooms/${id}/reconstruct`, {
      apiVersion: 'v1',
      ...(input.prompts ? { prompts: input.prompts } : {}),
    });
    const deadline = Date.now() + this.reconstructTimeoutMs;
    for (;;) {
      input.onProgress?.(job);
      if (job.status === 'done') {
        if (!job.result) throw localError('invalid_response', 'Job finished without a room.', false);
        return job.result;
      }
      if (job.status === 'failed') {
        throw job.error
          ? new ApiError(job.error, null)
          : localError('reconstruction_failed', '3D reconstruction failed.', true);
      }
      if (Date.now() > deadline) {
        throw localError('timeout', '3D reconstruction is taking too long.', true);
      }
      await new Promise((r) => setTimeout(r, this.pollIntervalMs));
      job = await this.request<ReconstructionJob>(
        'GET',
        `jobs/${encodeURIComponent(job.jobId)}`,
      );
    }
  }

  saveTwin(twin: RoomSession): Promise<RoomSession> {
    return this.request('PUT', `rooms/${encodeURIComponent(twin.sessionId)}`, twin);
  }

  getRoomAssets(sessionId: SessionId): Promise<RoomAssets> {
    return this.request('GET', `rooms/${encodeURIComponent(sessionId)}/assets`);
  }

  async listModules(): Promise<SafetyModuleSummary[]> {
    const list = await this.request<ModuleList>('GET', 'modules');
    return list.modules;
  }

  runModule(moduleId: ModuleId, input: ModuleRunRequest): Promise<ModuleRunResult> {
    return this.request('POST', `modules/${encodeURIComponent(moduleId)}/run`, input);
  }

  compare(moduleId: ModuleId, input: ModuleRunRequest): Promise<ComparisonResult> {
    return this.request('POST', `modules/${encodeURIComponent(moduleId)}/compare`, input);
  }

  getPoses(keyframesUrl: string): Promise<PosesDocument> {
    return this.request('GET', keyframesUrl);
  }

  assetUri(url: string): string | null {
    return resolveApiUrl(this.baseUrl, url);
  }

  getAgentAnalysis(input: AgentAnalyzeRequest): Promise<SafetyAnalysis> {
    return this.request('POST', 'agent/analyze', input);
  }

  askAgent(input: AgentAskRequest): Promise<AgentAnswer> {
    return this.request('POST', 'agent/ask', input);
  }
}
