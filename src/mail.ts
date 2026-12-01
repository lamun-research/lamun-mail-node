import { randomUUID } from "node:crypto";
import { LamunError } from "./errors.js";
import type { Lamun } from "./client.js";
import type {
  DeliveryStatus,
  MessageStatusResult,
  RequestOptions,
  SendEmailInput,
  SendEmailResult,
  SendOptions,
  SendTemplateInput,
  SendTemplateResult,
} from "./types.js";

/** 1-128 visible ASCII characters (0x21-0x7E): no spaces, no control chars. */
const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7E]{1,128}$/;

function resolveIdempotencyKey(supplied: string | undefined): string {
  if (supplied === undefined) {
    const generated = randomUUID();
    // Validate generated key to ensure structural safety (same validation for all paths)
    if (!IDEMPOTENCY_KEY_PATTERN.test(generated)) {
      throw new LamunError({
        code: "invalid_idempotency_key",
        message:
          "Generated idempotency key does not match the required format. " +
          "Must be 1-128 visible ASCII characters (0x21-0x7E), with no spaces or control characters.",
      });
    }
    return generated;
  }
  if (!IDEMPOTENCY_KEY_PATTERN.test(supplied)) {
    throw new LamunError({
      code: "invalid_idempotency_key",
      message:
        "idempotencyKey must be 1-128 visible ASCII characters (0x21-0x7E), " +
        "with no spaces or control characters.",
    });
  }
  return supplied;
}

function requireTrackingId(messageId: unknown, requestId?: string): void {
  if (typeof messageId !== "string" || !messageId.trim()) {
    throw new LamunError({
      code: "invalid_response",
      message: "Mail may have been accepted but the response has no tracking ID. Keep the original idempotency key.",
      requestId,
    });
  }
}

interface SendAcceptedData {
  messageId: string;
  status: "queued";
  statusUrl: string;
  from?: string;
  to?: string;
  subject?: string;
  acceptedAt?: string;
}

interface SendTemplateData {
  messageId: string;
  statusUrl: string;
  [key: string]: unknown;
}

interface MessageStatusData {
  sendId?: string;
  messageId: string;
  status: DeliveryStatus;
  to: string | null;
  subject: string | null;
  isDelivered: boolean;
  isBounced: boolean;
  failureReason?: string | null;
  pending?: boolean;
  acceptedAt?: string | null;
  deliveredAt?: string | null;
  bouncedAt?: string | null;
}

/**
 * Mail-sending and status-lookup operations for the Lamun Public API.
 *
 * Accessed via `lamun.mail`; never construct this class directly. Every
 * method delegates HTTP concerns (auth, timeouts, envelope unwrapping,
 * error mapping) to {@link Lamun.request}.
 */
export class MailResource {
  readonly #client: Lamun;

  constructor(client: Lamun) {
    this.#client = client;
  }

  /**
   * Queues an email for delivery (`POST /v1/mail/send`).
   *
   * Sends an `Idempotency-Key` header — generated as a UUID unless
   * `options.idempotencyKey` is supplied — so that retrying with the same
   * key is always safe. The key that was actually used is returned on
   * `result.idempotencyKey`. This method never retries automatically.
   */
  async send(input: SendEmailInput, options: SendOptions = {}): Promise<SendEmailResult> {
    const idempotencyKey = resolveIdempotencyKey(options.idempotencyKey);
    const result = await this.#client.request<SendAcceptedData>({
      method: "POST",
      path: "/v1/mail/send",
      body: input,
      headers: { "idempotency-key": idempotencyKey },
      requestOptions: options,
    });

    requireTrackingId(result.data.messageId, result.requestId);
    return {
      ...result.data,
      idempotencyKey,
      requestId: result.requestId,
      idempotentReplayed: result.idempotentReplayed,
    };
  }

  /**
   * Sends an email using an active Lamun Mail template
   * (`POST /v1/mail/send-template`).
   *
   * Same idempotency-key handling as {@link send}. The API may return
   * additional fields beyond `messageId`/`statusUrl`; they are preserved on
   * the result rather than dropped.
   *
   * Note: The `/v1/mail/send-template` endpoint does not send the
   * `Idempotent-Replayed` header, so the result omits `idempotentReplayed`
   * (unlike {@link send}, which includes it).
   */
  async sendTemplate(input: SendTemplateInput, options: SendOptions = {}): Promise<SendTemplateResult> {
    const idempotencyKey = resolveIdempotencyKey(options.idempotencyKey);
    const result = await this.#client.request<SendTemplateData>({
      method: "POST",
      path: "/v1/mail/send-template",
      body: input,
      headers: { "idempotency-key": idempotencyKey },
      requestOptions: options,
    });

    // Spread ...result.data first, then set explicit fields. This order ensures
    // idempotencyKey and requestId override any conflicting fields from result.data.
    requireTrackingId(result.data.messageId, result.requestId);
    return {
      ...result.data,
      idempotencyKey,
      requestId: result.requestId,
    };
  }

  /**
   * Gets the current delivery status of a message
   * (`GET /v1/mail/messages/{messageId}`).
   *
   * `messageId` is URL-encoded before being placed on the path, since it may
   * contain characters that aren't safe to interpolate directly. There is no
   * idempotency key for GET requests.
   */
  async getMessageStatus(messageId: string, options: RequestOptions = {}): Promise<MessageStatusResult> {
    const result = await this.#client.request<MessageStatusData>({
      method: "GET",
      path: `/v1/mail/messages/${encodeURIComponent(messageId)}`,
      requestOptions: options,
    });

    return {
      ...(result.data.sendId ? { sendId: result.data.sendId } : {}),
      messageId: result.data.messageId,
      status: result.data.status,
      to: result.data.to,
      subject: result.data.subject,
      isDelivered: result.data.isDelivered,
      isBounced: result.data.isBounced,
      failureReason: result.data.failureReason ?? null,
      pending: result.data.pending,
      acceptedAt: result.data.acceptedAt ?? null,
      deliveredAt: result.data.deliveredAt ?? null,
      bouncedAt: result.data.bouncedAt ?? null,
      requestId: result.requestId,
    };
  }
}
