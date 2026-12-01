import { test } from "node:test";
import assert from "node:assert/strict";
import { Lamun } from "../src/client.js";
import { LamunError } from "../src/errors.js";

const API_KEY = "key_abc123.secret_zzz789supersecret";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fakeFetch(
  handler: (input: string, init: RequestInit) => Response | Promise<Response>,
): typeof globalThis.fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    return handler(url, init ?? {});
  }) as typeof globalThis.fetch;
}

function jsonResponse(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function client(handler: (input: string, init: RequestInit) => Response | Promise<Response>): Lamun {
  return new Lamun({ apiKey: API_KEY, fetch: fakeFetch(handler) });
}

// ---------------------------------------------------------------------------
// mail.send()
// ---------------------------------------------------------------------------

test("send() posts the input body, method, and Authorization/Idempotency-Key headers", async () => {
  let capturedUrl = "";
  let capturedMethod = "";
  let capturedBody: unknown;
  let capturedAuth = "";
  let capturedIdempotencyKey = "";

  const lamun = client((url, init) => {
    capturedUrl = url;
    capturedMethod = init.method ?? "";
    capturedBody = JSON.parse(String(init.body));
    const headers = new Headers(init.headers);
    capturedAuth = headers.get("authorization") ?? "";
    capturedIdempotencyKey = headers.get("idempotency-key") ?? "";
    return jsonResponse(202, {
      success: true,
      data: { messageId: "msg_1", status: "queued", statusUrl: "https://api.lamun.my.id/v1/mail/messages/msg_1" },
    });
  });

  await lamun.mail.send({ to: "a@example.com", subject: "Hi", unsubscribeUrl: "https://example.com/u/token", text: "plain", html: "<p>plain</p>" });

  assert.equal(capturedUrl, "https://api.lamun.my.id/v1/mail/send");
  assert.equal(capturedMethod, "POST");
  assert.deepEqual(capturedBody, { to: "a@example.com", subject: "Hi", unsubscribeUrl: "https://example.com/u/token", text: "plain", html: "<p>plain</p>" });
  assert.equal(capturedAuth, `Bearer ${API_KEY}`);
  assert.ok(UUID_RE.test(capturedIdempotencyKey));
});

test("send() forwards cc and bcc as a single address string", async () => {
  let capturedBody: Record<string, unknown> = {};
  const lamun = client((_url, init) => {
    capturedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    return jsonResponse(202, {
      success: true,
      data: { messageId: "msg_1", status: "queued", statusUrl: "https://x/status" },
    });
  });

  await lamun.mail.send({
    to: "a@example.com",
    subject: "Hi",
    text: "plain",
    cc: "cc@example.com",
    bcc: "bcc@example.com",
  });

  assert.equal(capturedBody["cc"], "cc@example.com");
  assert.equal(capturedBody["bcc"], "bcc@example.com");
});

test("send() forwards cc and bcc as arrays of addresses", async () => {
  let capturedBody: Record<string, unknown> = {};
  const lamun = client((_url, init) => {
    capturedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    return jsonResponse(202, {
      success: true,
      data: { messageId: "msg_1", status: "queued", statusUrl: "https://x/status" },
    });
  });

  await lamun.mail.send({
    to: "a@example.com",
    subject: "Hi",
    text: "plain",
    cc: ["cc1@example.com", "cc2@example.com"],
    bcc: ["bcc1@example.com"],
  });

  assert.deepEqual(capturedBody["cc"], ["cc1@example.com", "cc2@example.com"]);
  assert.deepEqual(capturedBody["bcc"], ["bcc1@example.com"]);
});

test("send() never includes idempotencyKey in the JSON body", async () => {
  let capturedBody: unknown;
  const lamun = client((_url, init) => {
    capturedBody = JSON.parse(String(init.body));
    return jsonResponse(202, {
      success: true,
      data: { messageId: "msg_1", status: "queued", statusUrl: "https://x/status" },
    });
  });

  await lamun.mail.send(
    { to: "a@example.com", subject: "Hi" },
    { idempotencyKey: "caller-key-1" },
  );

  assert.ok(capturedBody && typeof capturedBody === "object");
  assert.equal("idempotencyKey" in (capturedBody as object), false);
});

test("send() generates a UUID idempotency key when the caller supplies none, and returns it", async () => {
  let capturedHeaderKey = "";
  const lamun = client((_url, init) => {
    const headers = new Headers(init.headers);
    capturedHeaderKey = headers.get("idempotency-key") ?? "";
    return jsonResponse(202, {
      success: true,
      data: { messageId: "msg_1", status: "queued", statusUrl: "https://x/status" },
    });
  });

  const result = await lamun.mail.send({ to: "a@example.com", subject: "Hi" });

  assert.ok(UUID_RE.test(capturedHeaderKey));
  assert.equal(result.idempotencyKey, capturedHeaderKey);
});

test("send() preserves a caller-supplied idempotency key and returns it", async () => {
  let capturedHeaderKey = "";
  const lamun = client((_url, init) => {
    const headers = new Headers(init.headers);
    capturedHeaderKey = headers.get("idempotency-key") ?? "";
    return jsonResponse(202, {
      success: true,
      data: { messageId: "msg_1", status: "queued", statusUrl: "https://x/status" },
    });
  });

  const result = await lamun.mail.send(
    { to: "a@example.com", subject: "Hi" },
    { idempotencyKey: "my-safe-retry-key-42" },
  );

  assert.equal(capturedHeaderKey, "my-safe-retry-key-42");
  assert.equal(result.idempotencyKey, "my-safe-retry-key-42");
});

test("send() rejects an invalid idempotency key without making a request", async () => {
  let fetchCalled = false;
  const lamun = client(() => {
    fetchCalled = true;
    return jsonResponse(202, { success: true, data: { messageId: "x", status: "queued", statusUrl: "https://x" } });
  });

  const invalidKeys = ["", "a".repeat(129), "has space", "has\ttab", "line\nbreak"];
  for (const key of invalidKeys) {
    await assert.rejects(
      lamun.mail.send({ to: "a@example.com", subject: "Hi" }, { idempotencyKey: key }),
      (err: unknown) => {
        assert.ok(err instanceof LamunError);
        assert.equal(err.code, "invalid_idempotency_key");
        return true;
      },
    );
  }
  assert.equal(fetchCalled, false);
});

test("send() returns the full SendEmailResult shape, including requestId and idempotentReplayed", async () => {
  const lamun = client(() =>
    jsonResponse(
      202,
      {
        success: true,
        data: {
          messageId: "msg_42",
          status: "queued",
          statusUrl: "https://api.lamun.my.id/v1/mail/messages/msg_42",
          from: "noreply@example.com",
          to: "a@example.com",
          subject: "Hi",
          acceptedAt: "2026-07-29T00:00:00.000Z",
        },
      },
      { "x-request-id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "idempotent-replayed": "true" },
    ),
  );

  const result = await lamun.mail.send(
    { to: "a@example.com", subject: "Hi" },
    { idempotencyKey: "retry-key" },
  );

  assert.equal(result.messageId, "msg_42");
  assert.equal(result.status, "queued");
  assert.equal(result.statusUrl, "https://api.lamun.my.id/v1/mail/messages/msg_42");
  assert.equal(result.from, "noreply@example.com");
  assert.equal(result.to, "a@example.com");
  assert.equal(result.subject, "Hi");
  assert.equal(result.acceptedAt, "2026-07-29T00:00:00.000Z");
  assert.equal(result.idempotencyKey, "retry-key");
  assert.equal(result.requestId, "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
  assert.equal(result.idempotentReplayed, true);
});

// ---------------------------------------------------------------------------
// mail.sendTemplate()
// ---------------------------------------------------------------------------

test("sendTemplate() posts templateId/data/attachments and returns messageId/statusUrl/idempotencyKey", async () => {
  let capturedBody: unknown;
  let capturedIdempotencyKey = "";
  const lamun = client((_url, init) => {
    capturedBody = JSON.parse(String(init.body));
    const headers = new Headers(init.headers);
    capturedIdempotencyKey = headers.get("idempotency-key") ?? "";
    return jsonResponse(200, {
      success: true,
      data: { messageId: "msg_7", statusUrl: "https://api.lamun.my.id/v1/mail/messages/msg_7" },
    });
  });

  const attachments = [{ filename: "f.txt", content: "aGVsbG8=" }];
  const result = await lamun.mail.sendTemplate(
    { templateId: "tpl_1", to: "a@example.com", data: { name: "Budi" }, attachments },
    { idempotencyKey: "tpl-key-1" },
  );

  assert.deepEqual(capturedBody, {
    templateId: "tpl_1",
    to: "a@example.com",
    data: { name: "Budi" },
    attachments,
  });
  assert.equal(capturedIdempotencyKey, "tpl-key-1");
  assert.equal(result.messageId, "msg_7");
  assert.equal(result.statusUrl, "https://api.lamun.my.id/v1/mail/messages/msg_7");
  assert.equal(result.idempotencyKey, "tpl-key-1");
});

test("sendTemplate() generates an idempotency key when none is supplied", async () => {
  let capturedHeaderKey = "";
  const lamun = client((_url, init) => {
    const headers = new Headers(init.headers);
    capturedHeaderKey = headers.get("idempotency-key") ?? "";
    return jsonResponse(200, { success: true, data: { messageId: "msg_7", statusUrl: "https://x" } });
  });

  const result = await lamun.mail.sendTemplate({ templateId: "tpl_1", to: "a@example.com" });

  assert.ok(UUID_RE.test(capturedHeaderKey));
  assert.equal(result.idempotencyKey, capturedHeaderKey);
});

test("sendTemplate() rejects an invalid idempotency key without making a request", async () => {
  let fetchCalled = false;
  const lamun = client(() => {
    fetchCalled = true;
    return jsonResponse(200, { success: true, data: { messageId: "x", statusUrl: "https://x" } });
  });

  await assert.rejects(
    lamun.mail.sendTemplate({ templateId: "tpl_1", to: "a@example.com" }, { idempotencyKey: "bad key" }),
    (err: unknown) => {
      assert.ok(err instanceof LamunError);
      assert.equal(err.code, "invalid_idempotency_key");
      return true;
    },
  );
  assert.equal(fetchCalled, false);
});

test("sendTemplate() surfaces additional response fields via the index signature", async () => {
  const lamun = client(() =>
    jsonResponse(200, {
      success: true,
      data: { messageId: "msg_7", statusUrl: "https://x", provider: "ses" },
    }),
  );

  const result = await lamun.mail.sendTemplate({ templateId: "tpl_1", to: "a@example.com" });
  assert.equal(result["provider"], "ses");
});

test("sendTemplate() does NOT include idempotentReplayed in the result (even if server headers it)", async () => {
  const lamun = client(() =>
    jsonResponse(
      200,
      {
        success: true,
        data: {
          messageId: "msg_7",
          statusUrl: "https://x",
        },
      },
      { "x-request-id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "idempotent-replayed": "true" },
    ),
  );

  const result = await lamun.mail.sendTemplate({ templateId: "tpl_1", to: "a@example.com" });

  // idempotentReplayed must NOT be present in the sendTemplate result
  assert.ok(!("idempotentReplayed" in result), "sendTemplate result should not have idempotentReplayed field");
});

test("send() still includes idempotentReplayed in the result (regression guard)", async () => {
  const lamun = client(() =>
    jsonResponse(
      202,
      {
        success: true,
        data: {
          messageId: "msg_42",
          status: "queued",
          statusUrl: "https://api.lamun.my.id/v1/mail/messages/msg_42",
        },
      },
      { "x-request-id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "idempotent-replayed": "true" },
    ),
  );

  const result = await lamun.mail.send({ to: "a@example.com", subject: "Hi" });

  // send() must still include idempotentReplayed
  assert.ok("idempotentReplayed" in result, "send result should have idempotentReplayed field");
  assert.equal(result.idempotentReplayed, true);
});

// ---------------------------------------------------------------------------
// mail.getMessageStatus()
// ---------------------------------------------------------------------------

test("getMessageStatus() URL-encodes a messageId containing '/' and spaces", async () => {
  let capturedUrl = "";
  const lamun = client((url) => {
    capturedUrl = url;
    return jsonResponse(200, {
      success: true,
      data: {
        messageId: "weird/id with space",
        status: "queued",
        to: null,
        subject: null,
        isDelivered: false,
        isBounced: false,
      },
    });
  });

  await lamun.mail.getMessageStatus("weird/id with space");

  assert.equal(
    capturedUrl,
    `https://api.lamun.my.id/v1/mail/messages/${encodeURIComponent("weird/id with space")}`,
  );
});

test("getMessageStatus() accepts every DeliveryStatus value and returns the normalized shape", async () => {
  const statuses = ["queued", "deferred", "delivered", "bounced", "failed", "suppressed", "dropped"] as const;

  for (const status of statuses) {
    const lamun = client(() =>
      jsonResponse(200, {
        success: true,
        data: {
          messageId: "msg_1",
          status,
          to: "a@example.com",
          subject: "Hi",
          isDelivered: status === "delivered",
          isBounced: status === "bounced",
        },
      }),
    );

    const result = await lamun.mail.getMessageStatus("msg_1");
    assert.equal(result.status, status);
    assert.equal(result.messageId, "msg_1");
    assert.equal(result.to, "a@example.com");
    assert.equal(result.subject, "Hi");
  }
});

test("getMessageStatus() normalizes absent optional fields to null and carries requestId", async () => {
  const lamun = client(() =>
    jsonResponse(
      200,
      {
        success: true,
        data: {
          messageId: "msg_9",
          status: "bounced",
          to: "a@example.com",
          subject: "Hi",
          isDelivered: false,
          isBounced: true,
          failureReason: "mailbox_full",
        },
      },
      { "x-request-id": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" },
    ),
  );

  const result = await lamun.mail.getMessageStatus("msg_9");

  assert.equal(result.failureReason, "mailbox_full");
  assert.equal(result.acceptedAt, null);
  assert.equal(result.deliveredAt, null);
  assert.equal(result.bouncedAt, null);
  assert.equal(result.requestId, "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
});

test("getMessageStatus() has no idempotency key handling (GET has no such option)", async () => {
  let capturedHeaderKey: string | null = "unset";
  const lamun = client((_url, init) => {
    const headers = new Headers(init.headers);
    capturedHeaderKey = headers.get("idempotency-key");
    return jsonResponse(200, {
      success: true,
      data: {
        messageId: "msg_1",
        status: "queued",
        to: null,
        subject: null,
        isDelivered: false,
        isBounced: false,
      },
    });
  });

  await lamun.mail.getMessageStatus("msg_1");
  assert.equal(capturedHeaderKey, null);
});

test("a successful envelope without a tracking ID reports an invalid response", async () => {
  const lamun = client(() => jsonResponse(202, { success: true, data: { status: "queued" } }, { "x-request-id": "req-fixture" }));
  await assert.rejects(lamun.mail.send({ to: "a@example.com", subject: "test" }), (error: unknown) =>
    error instanceof LamunError && error.code === "invalid_response" && error.requestId === "req-fixture");
});
