import type { ErrorBody } from './types';

/** Every failed call rejects with this: the backend error envelope, or a local one. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly fallbackAvailable: boolean;
  readonly requestId: string | null;

  constructor(body: Omit<ErrorBody, 'requestId'> & { requestId?: string }, status: number | null) {
    super(body.message);
    this.name = 'ApiError';
    this.code = body.code;
    this.status = status;
    this.retryable = body.retryable;
    this.fallbackAvailable = body.fallbackAvailable;
    this.requestId = body.requestId ?? null;
  }
}
