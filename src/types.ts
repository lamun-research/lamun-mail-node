/**
 * Configuration accepted by the {@link Lamun} client constructor.
 */
export interface LamunOptions {
  /**
   * API key in `keyId.keySecret` form, used as-is as the bearer token.
   * Falls back to the `LAMUN_API_KEY` environment variable when omitted.
   */
  apiKey?: string;
  /** Overrides the default `https://api.lamun.my.id` base URL. */
  baseUrl?: string;
  /** Default per-request timeout in milliseconds. */
  timeoutMs?: number;
  /** Overrides the `fetch` implementation used for all requests. */
  fetch?: typeof globalThis.fetch;
}

/**
 * Per-request options accepted by SDK resource methods.
 */
export interface RequestOptions {
  /** Caller-supplied signal; aborting it aborts the in-flight request. */
  signal?: AbortSignal;
  /** Overrides the client's default timeout for this request only. */
  timeoutMs?: number;
  /** Optional UUID sent as `X-Request-Id` for correlation. */
  requestId?: string;
}

/**
 * Response metadata normalized from HTTP headers, attached to successful
 * results returned by resource methods.
 */
export interface LamunResponseMeta {
  /** Correlation id echoed back by the gateway, or read from the error body. */
  requestId?: string;
  /** True when the response was replayed from a prior idempotent request. */
  idempotentReplayed?: boolean;
}
