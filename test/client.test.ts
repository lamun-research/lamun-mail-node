import { test } from "node:test";
import assert from "node:assert/strict";
import { Lamun } from "../src/client.js";
import { LamunError } from "../src/errors.js";

const API_KEY = "key_abc123.secret_zzz789supersecret";

function fakeFetch(
  handler: (input: string, init: RequestInit) => Response | Promise<Response>,
): typeof globalThis.fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    return handler(url, init ?? {});
  }) as typeof globalThis.fetch;
}

function jsonResponse(
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

// ---------------------------------------------------------------------------
// Constructor / API key handling
// ---------------------------------------------------------------------------

test("constructor throws a safe error when no API key is available", () => {
  const originalEnv = process.env.LAMUN_API_KEY;
  delete process.env.LAMUN_API_KEY;
  try {
    assert.throws(() => new Lamun({}), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /api key/i);
      return true;
    });
  } finally {
    if (originalEnv === undefined) {
      delete process.env.LAMUN_API_KEY;
    } else {
      process.env.LAMUN_API_KEY = originalEnv;
    }
  }
});

test("constructor accepts an API key from LAMUN_API_KEY env var", () => {
  const originalEnv = process.env.LAMUN_API_KEY;
  process.env.LAMUN_API_KEY = API_KEY;
  try {
    assert.doesNotThrow(() => new Lamun({ fetch: fakeFetch(() => jsonResponse(200, {})) }));
  } finally {
    if (originalEnv === undefined) {
      delete process.env.LAMUN_API_KEY;
    } else {
      process.env.LAMUN_API_KEY = originalEnv;
    }
  }
});

test("LAMUN_API_KEY env var sends Authorization header with Bearer token", async () => {
  const originalEnv = process.env.LAMUN_API_KEY;
  process.env.LAMUN_API_KEY = API_KEY;
  try {
    let capturedAuthHeader = "";
    const client = new Lamun({
      fetch: fakeFetch((url, init) => {
        const headers = new Headers(init.headers);
        capturedAuthHeader = headers.get("authorization") ?? "";
        return jsonResponse(200, { success: true, data: { test: "ok" } });
      }),
    });

    await client.request({ method: "GET", path: "/v1/test" });
    assert.equal(capturedAuthHeader, `Bearer ${API_KEY}`);
  } finally {
    if (originalEnv === undefined) {
      delete process.env.LAMUN_API_KEY;
    } else {
      process.env.LAMUN_API_KEY = originalEnv;
    }
  }
});

// ---------------------------------------------------------------------------
// Success path
// ---------------------------------------------------------------------------

test("request() unwraps { success: true, data } on a successful response", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch((url, init) => {
      assert.equal(url, "https://api.lamun.my.id/v1/mail/messages/msg_1");
      assert.equal(init.method, "GET");
      const headers = new Headers(init.headers);
      assert.equal(headers.get("authorization"), `Bearer ${API_KEY}`);
      return jsonResponse(
        200,
        { success: true, data: { messageId: "msg_1", status: "queued" } },
        { "x-request-id": "11111111-1111-1111-1111-111111111111" },
      );
    }),
  });

  const result = await client.request<{ messageId: string; status: string }>({
    method: "GET",
    path: "/v1/mail/messages/msg_1",
  });

  assert.deepEqual(result.data, { messageId: "msg_1", status: "queued" });
  assert.equal(result.requestId, "11111111-1111-1111-1111-111111111111");
});

test("request() reports idempotentReplayed from the response header", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(() =>
      jsonResponse(
        202,
        { success: true, data: { messageId: "msg_1" } },
        { "idempotent-replayed": "true" },
      ),
    ),
  });

  const result = await client.request<{ messageId: string }>({
    method: "POST",
    path: "/v1/mail/send",
    body: { to: "a@example.com", subject: "hi" },
  });

  assert.equal(result.idempotentReplayed, true);
});

test("request() sends requestId as x-request-id header", async () => {
  const requestId = "12345678-1234-1234-1234-123456789012";
  let capturedXRequestIdHeader = "";
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch((url, init) => {
      const headers = new Headers(init.headers);
      capturedXRequestIdHeader = headers.get("x-request-id") ?? "";
      return jsonResponse(200, { success: true, data: { test: "ok" } });
    }),
  });

  await client.request({
    method: "GET",
    path: "/v1/test",
    requestOptions: { requestId },
  });

  assert.equal(capturedXRequestIdHeader, requestId);
});

// ---------------------------------------------------------------------------
// HTTP error path
// ---------------------------------------------------------------------------

test("request() maps an HTTP error body to LamunError with code/status/requestId", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(() =>
      jsonResponse(401, {
        success: false,
        error: "unauthorized",
        message: "Invalid API key",
        requestId: "22222222-2222-2222-2222-222222222222",
      }),
    ),
  });

  await assert.rejects(
    client.request({ method: "GET", path: "/v1/mail/messages/msg_1" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "unauthorized");
      assert.equal(err.status, 401);
      assert.equal(err.requestId, "22222222-2222-2222-2222-222222222222");
      return true;
    },
  );
});

test("request() maps 429 responses to LamunError.retryAfter from the Retry-After header", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(() =>
      jsonResponse(
        429,
        { success: false, error: "rate_limited", requestId: "33333333-3333-3333-3333-333333333333" },
        { "retry-after": "17" },
      ),
    ),
  });

  await assert.rejects(
    client.request({ method: "GET", path: "/v1/mail/messages/msg_1" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "rate_limited");
      assert.equal(err.status, 429);
      assert.equal(err.retryAfter, 17);
      return true;
    },
  );
});

// ---------------------------------------------------------------------------
// Invalid response path
// ---------------------------------------------------------------------------

test("request() rejects with invalid_response when a 2xx body has success:false", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(() => jsonResponse(200, { success: false, error: "should_not_happen" })),
  });

  await assert.rejects(
    client.request({ method: "GET", path: "/v1/mail/messages/msg_1" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "invalid_response");
      return true;
    },
  );
});

test("request() rejects with invalid_response when a 2xx body has success:true but data:null", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(() => jsonResponse(200, { success: true, data: null })),
  });

  await assert.rejects(
    client.request({ method: "GET", path: "/v1/mail/messages/msg_1" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "invalid_response");
      return true;
    },
  );
});

test("request() rejects with invalid_response on malformed JSON", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(
      () =>
        new Response("not json{{{", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    ),
  });

  await assert.rejects(
    client.request({ method: "GET", path: "/v1/mail/messages/msg_1" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "invalid_response");
      return true;
    },
  );
});

// ---------------------------------------------------------------------------
// Timeout / abort / network error
// ---------------------------------------------------------------------------

test("request() rejects with request_timeout when the request exceeds the timeout", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    timeoutMs: 20,
    fetch: fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init.signal;
          signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    ),
  });

  await assert.rejects(
    client.request({ method: "GET", path: "/v1/mail/messages/msg_1" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "request_timeout");
      return true;
    },
  );
});

test("request() rejects with request_aborted when the caller's signal aborts", async () => {
  const controller = new AbortController();
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init.signal;
          signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    ),
  });

  const pending = client.request({
    method: "GET",
    path: "/v1/mail/messages/msg_1",
    requestOptions: { signal: controller.signal },
  });
  controller.abort();

  await assert.rejects(pending, (err: unknown) => {
    assert.ok(err instanceof LamunError);
    assert.equal(err.code, "request_aborted");
    return true;
  });
});

test("request() rejects with network_error when fetch itself throws", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(() => {
      throw new TypeError("fetch failed");
    }),
  });

  await assert.rejects(
    client.request({ method: "GET", path: "/v1/mail/messages/msg_1" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "network_error");
      return true;
    },
  );
});

// ---------------------------------------------------------------------------
// API key never leaks
// ---------------------------------------------------------------------------

test("the API key never appears in a LamunError's message or JSON.stringify() output", async () => {
  const client = new Lamun({
    apiKey: API_KEY,
    fetch: fakeFetch(() =>
      jsonResponse(401, {
        success: false,
        error: "unauthorized",
        message: "Invalid API key",
        requestId: "44444444-4444-4444-4444-444444444444",
      }),
    ),
  });

  try {
    await client.request({ method: "GET", path: "/v1/mail/messages/msg_1" });
    assert.fail("expected request() to reject");
  } catch (err) {
    assert.ok(err instanceof LamunError);
    assert.ok(!err.message.includes(API_KEY));
    assert.ok(!JSON.stringify(err).includes(API_KEY));
    assert.ok(!JSON.stringify(client).includes(API_KEY));
  }
});
