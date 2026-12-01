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

/**
 * Per-request options for the send/sendTemplate mail methods.
 */
export interface SendOptions extends RequestOptions {
  /**
   * Client-generated idempotency key, 1-128 visible ASCII characters
   * (0x21-0x7E). When omitted, the SDK generates a UUID and returns it on
   * the result so callers can retry safely with the same key.
   */
  idempotencyKey?: string;
}

/**
 * A file attachment, base64-encoded. Build one with {@link toAttachment}
 * from raw bytes, or construct it directly if you already have base64.
 */
export interface Attachment {
  filename: string;
  /** Base64-encoded file content. */
  content: string;
  contentType?: string;
  /** Content-ID, for referencing the attachment from HTML via `cid:`. */
  cid?: string;
}

/**
 * Input for {@link MailResource.send}.
 */
export interface SendEmailInput {
  to: string;
  subject: string;
  /** Recipient-specific HTTPS endpoint for RFC 8058 one-click campaign unsubscribe. */
  unsubscribeUrl?: string;
  text?: string;
  html?: string;
  body?: string;
  cc?: string | string[] | null;
  bcc?: string | string[] | null;
  attachments?: Attachment[];
  trackingEnabled?: boolean;
  provider?: string;
}

/**
 * Input for {@link MailResource.sendTemplate}.
 */
export interface SendTemplateInput {
  templateId: string;
  to: string;
  data?: Record<string, unknown>;
  attachments?: Attachment[];
  trackingEnabled?: boolean;
  provider?: string;
}

/**
 * Delivery status values returned by the Public API.
 */
export type DeliveryStatus =
  | "queued"
  | "deferred"
  | "delivered"
  | "bounced"
  | "failed"
  | "suppressed"
  | "dropped"
  | "partial"
  | "ambiguous";

/**
 * Result of {@link MailResource.send}.
 */
export interface SendEmailResult {
  /** Tracking ID assigned by the mail command queue, when available. */
  sendId?: string;
  messageId: string;
  status: "queued";
  statusUrl: string;
  from?: string;
  to?: string;
  subject?: string;
  acceptedAt?: string;
  /** The idempotency key that was actually sent; save it to retry safely. */
  idempotencyKey: string;
  requestId?: string;
  idempotentReplayed?: boolean;
}

/**
 * Result of {@link MailResource.sendTemplate}. The API may return additional
 * fields beyond the documented ones; they're preserved via the index
 * signature rather than dropped.
 */
export interface SendTemplateResult {
  /** Tracking ID assigned by the mail command queue, when available. */
  sendId?: string;
  messageId: string;
  statusUrl: string;
  /** The idempotency key that was actually sent; save it to retry safely. */
  idempotencyKey: string;
  requestId?: string;
  idempotentReplayed?: boolean;
  [key: string]: unknown;
}

/**
 * Result of {@link MailResource.getMessageStatus}.
 */
export interface MessageStatusResult {
  /** Tracking ID assigned by the mail command queue, when available. */
  sendId?: string;
  messageId: string;
  status: DeliveryStatus;
  to: string | null;
  subject: string | null;
  isDelivered: boolean;
  isBounced: boolean;
  failureReason: string | null;
  pending?: boolean;
  acceptedAt: string | null;
  deliveredAt: string | null;
  bouncedAt: string | null;
  requestId?: string;
}
