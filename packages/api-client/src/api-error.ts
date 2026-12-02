import { ErrorResponseSchema, type ErrorCode, type ErrorDetail } from '@board/contracts';

/** Client-side failures that never reached (or never came back from) the API. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'INVALID_RESPONSE' | 'UNKNOWN_ERROR';

/** Single normalized error type surfaced to the frontend for every failed API call. */
export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: ErrorCode | ClientErrorCode,
    message: string,
    readonly details: readonly ErrorDetail[] = [],
    readonly correlationId?: string,
    readonly reason?: string,
    /** The raw error body, for endpoints that add fields to `ErrorResponse` (e.g. canvas conflicts). */
    readonly body?: unknown,
  ) {
    super(message);
  }

  /** Builds an ApiError from a non-2xx response, tolerating bodies that do not follow the contract. */
  static async fromResponse(response: Response): Promise<ApiError> {
    const body: unknown = await response.json().catch(() => undefined);
    const parsed = ErrorResponseSchema.safeParse(body);
    if (parsed.success) {
      const { code, reason, message, details, correlationId } = parsed.data;
      return new ApiError(
        response.status,
        code,
        message,
        details ?? [],
        correlationId,
        reason,
        body,
      );
    }
    return new ApiError(
      response.status,
      'UNKNOWN_ERROR',
      `Request failed with status ${response.status}`,
    );
  }
}
