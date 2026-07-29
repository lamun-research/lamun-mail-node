import { LamunError } from "./errors.js";
import { MailResource } from "./mail.js";
import type { LamunOptions, LamunResponseMeta, RequestOptions } from "./types.js";

const DEFAULT_BASE_URL = "https://api.lamun.my.id";
const DEFAULT_TIMEOUT_MS = 30_000;

const MISSING_API_KEY_MESSAGE =
  "Lamun API key is required. Pass { apiKey } to the Lamun constructor or " +
  "set the LAMUN_API_KEY environment variable.";

/** A parsed `{ success, ... }` envelope, before we know if it's valid. */
interface EnvelopeLike {
  success?: unknown;
  data?: unknown;
  error?: unknown;
  message?: unknown;
  requestId?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Internal shape passed to {@link Lamun.request}. */
export interface LamunRequestInit {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  requestOptions?: RequestOptions;
}

export type LamunRequestResult<T> = LamunResponseMeta & { data: T };

/**
 * Low-level HTTP client for the Lamun Mail Public API.
 *
 * Handles auth, timeouts/aborts, JSON parsing and the `{ success, data }`
 * response envelope. Resource classes (e.g. the mail resource) are expected
 * to call {@link Lamun.request} rather than reimplementing any of this.
 */
export class Lamun {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #timeoutMs: number;
  readonly #fetch: typeof globalThis.fetch;

  /** Mail-sending and status-lookup operations. */
  readonly mail: MailResource;

  constructor(options: LamunOptions = {}) {
    const apiKey = options.apiKey ?? process.env["LAMUN_API_KEY"];
    if (!apiKey) {
      throw new LamunError({ code: "missing_api_key", message: MISSING_API_KEY_MESSAGE });
    }
    if (!options.fetch && typeof globalThis.fetch !== "function") {
      throw new LamunError({
        code: "missing_fetch",
        message:
          "No global fetch is available. Pass { fetch } explicitly or run on Node 18.17+.",
      });
    }

    this.#apiKey = apiKey;
    this.#baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.mail = new MailResource(this);
  }

  /**
   * Sends a request to the Public API and unwraps its `{ success, data }`
   * envelope. Throws {@link LamunError} for every failure mode: HTTP error
   * responses, malformed/unexpected bodies, timeouts, caller aborts and
   * network failures.
   */
  async request<T>(init: LamunRequestInit): Promise<LamunRequestResult<T>> {
    const url = `${this.#baseUrl}${init.path}`;
    const timeoutMs = init.requestOptions?.timeoutMs ?? this.#timeoutMs;

    const headers: Record<string, string> = {
      authorization: `Bearer ${this.#apiKey}`,
      ...init.headers,
    };
    if (init.body !== undefined) {
      headers["content-type"] = "application/json";
    }
    if (init.requestOptions?.requestId) {
      headers["x-request-id"] = init.requestOptions.requestId;
    }

    const controller = new AbortController();
    let timedOut = false;
    let callerAborted = false;
    const callerSignal = init.requestOptions?.signal;

    const onCallerAbort = () => {
      callerAborted = true;
      controller.abort();
    };
    if (callerSignal) {
      if (callerSignal.aborted) {
        callerAborted = true;
        controller.abort();
      } else {
        callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    };

    let response: Response;
    try {
      response = await this.#fetch(url, {
        method: init.method,
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });
    } catch (cause) {
      cleanup();
      if (callerAborted) {
        throw new LamunError({ code: "request_aborted", message: "The request was aborted.", cause });
      }
      if (timedOut) {
        throw new LamunError({
          code: "request_timeout",
          message: `Request timed out after ${timeoutMs}ms.`,
          cause,
        });
      }
      throw new LamunError({ code: "network_error", message: "The request failed to reach the server.", cause });
    }
    cleanup();

    const requestIdHeader = response.headers.get("x-request-id") ?? undefined;
    const idempotentReplayed = response.headers.get("idempotent-replayed") === "true";
    const retryAfterHeader = response.headers.get("retry-after");
    const retryAfter =
      retryAfterHeader !== null && retryAfterHeader.trim() !== "" && !Number.isNaN(Number(retryAfterHeader))
        ? Number(retryAfterHeader)
        : undefined;

    let body: unknown;
    try {
      const text = await response.text();
      body = text.length > 0 ? JSON.parse(text) : undefined;
    } catch (cause) {
      throw new LamunError({
        code: "invalid_response",
        message: "The server returned a response that could not be parsed as JSON.",
        status: response.status,
        requestId: requestIdHeader,
        cause,
      });
    }

    if (!response.ok) {
      const envelope: EnvelopeLike = isRecord(body) ? body : {};
      if (envelope.success === false && typeof envelope.error === "string") {
        throw new LamunError({
          code: envelope.error,
          message: typeof envelope.message === "string" ? envelope.message : envelope.error,
          status: response.status,
          requestId: typeof envelope.requestId === "string" ? envelope.requestId : requestIdHeader,
          retryAfter,
        });
      }
      throw new LamunError({
        code: "invalid_response",
        message: `The server returned an error response (status ${response.status}) that did not match the expected error shape.`,
        status: response.status,
        requestId: requestIdHeader,
        retryAfter,
      });
    }

    const envelope: EnvelopeLike = isRecord(body) ? body : {};
    if (envelope.success !== true || !isRecord(envelope.data)) {
      throw new LamunError({
        code: "invalid_response",
        message: "The server returned a successful status but the response body did not match the expected shape.",
        status: response.status,
        requestId: requestIdHeader,
      });
    }

    return {
      data: envelope.data as T,
      requestId: requestIdHeader,
      idempotentReplayed,
    };
  }
}
