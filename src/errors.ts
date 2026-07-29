/**
 * Options used to construct a {@link LamunError}.
 */
export interface LamunErrorOptions {
  /**
   * Machine-readable error code.
   *
   * For request-level failures this is one of the SDK's own codes
   * (`request_timeout`, `request_aborted`, `network_error`,
   * `invalid_response`) or, when the API itself returned a structured
   * error body, the value of that body's `error` field verbatim.
   */
  code: string;
  /** Human-readable message. Must never contain the API key. */
  message?: string;
  /** HTTP status code, when the error originated from an HTTP response. */
  status?: number;
  /** Request correlation id, when available. */
  requestId?: string;
  /** Seconds to wait before retrying, parsed from a `Retry-After` header. */
  retryAfter?: number;
  /** Underlying cause (e.g. the original fetch/AbortError), for debugging. */
  cause?: unknown;
}

/**
 * Error thrown by every SDK operation that fails, whether the failure comes
 * from the network layer, the client's own request handling, or a
 * structured error response from the Lamun Public API.
 *
 * `LamunError` never carries the API key: only status, code, requestId and
 * retryAfter are exposed as enumerable fields, and `message` is always
 * built from server-provided text or from a fixed, static SDK string.
 */
export class LamunError extends Error {
  readonly status?: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryAfter?: number;

  constructor(options: LamunErrorOptions) {
    super(options.message ?? options.code,
      options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "LamunError";
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.retryAfter = options.retryAfter;
    Object.setPrototypeOf(this, LamunError.prototype);
  }
}
