# @lamun.my.id/mail-node

Thin Node.js SDK for the [Lamun Mail Public API](https://api.lamun.my.id).

- Node.js `>=18.17`
- Dual ESM/CommonJS build, with TypeScript declarations
- Zero runtime dependencies

## Install

```sh
npm install @lamun.my.id/mail-node
```

## Security warning

Your API key grants full send access on your account. **Only use it on a
trusted server** — a backend you control. Never embed it in a browser bundle,
a mobile app, or any other client-side code where it could be extracted and
abused.

## Quick start

Set your API key as an environment variable:

```sh
export LAMUN_API_KEY="key_abc123.your_secret_here"
```

```ts
import { Lamun } from "@lamun.my.id/mail-node";

// Reads LAMUN_API_KEY from the environment when apiKey is omitted.
const lamun = new Lamun();

const result = await lamun.mail.send({
  to: "customer@example.com",
  subject: "Pesanan diterima",
  text: "Pesanan kamu sedang diproses.",
});

console.log(result.messageId, result.status); // "msg_...", "queued"
```

You can also pass options explicitly. **Prefer reading the key from the
environment** — the string below is only a placeholder to show the shape; never
paste a real key into source or commit it to a repo:

```ts
const lamun = new Lamun({
  apiKey: process.env.LAMUN_API_KEY,  // keep the real key in env, not in code
  baseUrl: "https://api.lamun.my.id", // override for testing
  timeoutMs: 30_000,                  // default per-request timeout
});
```

## Sending email

### Plain text

```ts
const result = await lamun.mail.send({
  to: "customer@example.com",
  subject: "Pesanan diterima",
  text: "Pesanan kamu sedang diproses.",
});
```

### HTML (with a plain-text fallback)

```ts
const result = await lamun.mail.send({
  to: "customer@example.com",
  subject: "Pesanan diterima",
  text: "Pesanan kamu sedang diproses.",
  html: "<p>Pesanan kamu sedang diproses.</p>",
});
```

### CC and BCC

`cc` and `bcc` each accept a single address or an array of addresses:

```ts
await lamun.mail.send({
  to: "customer@example.com",
  subject: "Pesanan diterima",
  text: "Pesanan kamu sedang diproses.",
  cc: "sales@example.com",
  bcc: ["ops@example.com", "archive@example.com"],
});
```

`result` has the shape:

```ts
{
  messageId: string;
  status: "queued";
  statusUrl: string;
  from?: string;
  to?: string;
  subject?: string;
  acceptedAt?: string;
  idempotencyKey: string;
  requestId?: string;
  idempotentReplayed?: boolean;
}
```

`status: "queued"` only means Lamun accepted the message into its delivery
queue — see [Delivery status](#delivery-status-queued-vs-delivered) for what
happens next.

### Templates

Send using an active Lamun Mail template instead of raw `text`/`html`:

```ts
const result = await lamun.mail.sendTemplate({
  templateId: "tpl_1",
  to: "customer@example.com",
  data: { name: "Budi" },
});

console.log(result.messageId, result.statusUrl);
```

`sendTemplate` returns `{ messageId, statusUrl, idempotencyKey, requestId, ...
}`. The API may include extra fields beyond these (e.g. `provider`); they are
preserved on the result rather than dropped, so you can read them too.

### Attachments

Build attachments from raw bytes (`Buffer` or `Uint8Array`) with
`toAttachment` — it just base64-encodes them, it never touches the
filesystem, so reading the file is your responsibility:

```ts
import { readFile } from "node:fs/promises";
import { toAttachment } from "@lamun.my.id/mail-node";

const bytes = await readFile("./invoice.pdf");
const attachment = toAttachment("invoice.pdf", bytes, {
  contentType: "application/pdf",
});

await lamun.mail.send({
  to: "customer@example.com",
  subject: "Invoice",
  text: "Invoice terlampir.",
  attachments: [attachment],
});
```

You can also build an attachment directly from a `Uint8Array` in memory:

```ts
const attachment = toAttachment("report.csv", new Uint8Array([...]));
```

`toAttachment` also accepts a `cid` option so the attachment can be
referenced inline from HTML via `cid:` (e.g. an embedded logo):

```ts
const logo = toAttachment("logo.png", logoBytes, {
  contentType: "image/png",
  cid: "logo123",
});
```

**Size limit:** the combined size of all attachments, after decoding, must
not exceed **25 MB**. The SDK does not pre-validate this — it's enforced by
the API, which returns a `413`/`PayloadTooLarge` error if you go over.

## Checking delivery status

`send`/`sendTemplate` only tell you the message was *queued*, not delivered.
To find out what happened, poll `getMessageStatus` with the returned
`messageId`:

```ts
const status = await lamun.mail.getMessageStatus(result.messageId);

console.log(status.status); // "queued" | "deferred" | "delivered" | "bounced" | "failed" | "suppressed" | "dropped"
```

The SDK does **not** poll automatically — you decide the interval and when to
stop. A simple manual polling loop, stopping at a terminal status:

```ts
const TERMINAL_STATUSES = new Set(["delivered", "bounced", "failed", "suppressed", "dropped"]);

async function waitForDelivery(messageId: string, { intervalMs = 5000, timeoutMs = 5 * 60_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const status = await lamun.mail.getMessageStatus(messageId);
    if (TERMINAL_STATUSES.has(status.status)) {
      return status;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for delivery of ${messageId}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

const finalStatus = await waitForDelivery(result.messageId);
```

### Delivery status: `queued` vs `delivered`

- **`queued`** — Lamun has accepted the message into its outbound queue.
  Nothing has been attempted with the recipient's mail server yet.
- **`delivered`** — the recipient's mail server accepted the SMTP
  transaction. This is **not** a guarantee of inbox placement, that the
  message was opened, or that it wasn't later filtered as spam — it only
  means the remote server said "accepted" at the SMTP level.
- `deferred` — temporary failure; Lamun will retry.
- `bounced` / `failed` / `suppressed` / `dropped` — terminal, non-delivered
  outcomes. Check `status.failureReason` for details.

## Retrying safely with idempotency keys

Every call to `send`/`sendTemplate` sends an `Idempotency-Key` header. If you
don't supply one, the SDK generates a UUID for you and returns the key that
was actually used on `result.idempotencyKey`:

```ts
const result = await lamun.mail.send({ to: "customer@example.com", subject: "Hi", text: "..." });
console.log(result.idempotencyKey); // save this
```

To retry a send safely (e.g. after a timeout or network error where you don't
know if the first attempt reached the server), **reuse the same idempotency
key** — the API will recognize the retry and return the original result
instead of sending a duplicate email:

```ts
const idempotencyKey = result.idempotencyKey; // persisted from the first attempt

const retried = await lamun.mail.send(
  { to: "customer@example.com", subject: "Hi", text: "..." },
  { idempotencyKey },
);

if (retried.idempotentReplayed) {
  console.log("This was a replay of the original request, not a new send.");
}
```

You can also supply your own key up front instead of letting the SDK
generate one — any 1–128 visible ASCII characters (no spaces or control
characters) work, e.g. an order ID:

```ts
await lamun.mail.send(input, { idempotencyKey: `order-${orderId}` });
```

The SDK never retries a `send`/`sendTemplate` call automatically — retries
are always something you initiate, with a key you control.

## Error handling

Every failure — HTTP error responses, timeouts, aborts, network failures, or
unexpected response shapes — is thrown as a `LamunError`:

```ts
import { Lamun, LamunError } from "@lamun.my.id/mail-node";

try {
  await lamun.mail.send({ to: "customer@example.com", subject: "Hi", text: "..." });
} catch (err) {
  if (err instanceof LamunError) {
    console.error(err.code);       // e.g. "unauthorized", "rate_limited", "request_timeout"
    console.error(err.status);     // HTTP status, when the error came from an HTTP response
    console.error(err.requestId);  // correlation id, for support requests
    console.error(err.retryAfter); // seconds to wait, when the API sent a Retry-After header

    if (err.code === "rate_limited" && err.retryAfter) {
      // e.g. schedule a retry after err.retryAfter seconds
    }
  } else {
    throw err;
  }
}
```

`LamunError.message` never contains your API key or the raw `Authorization`
header, so it's safe to log directly.

Common `code` values:

| `code` | Meaning |
|---|---|
| (API-provided, e.g. `unauthorized`, `rate_limited`, `validation_error`) | The API returned a structured error response |
| `request_timeout` | The request exceeded its timeout |
| `request_aborted` | The caller's `AbortSignal` was aborted |
| `network_error` | The request never reached the server (DNS, connection, etc.) |
| `invalid_response` | The server responded, but not in the shape the SDK expects |
| `invalid_idempotency_key` | A supplied `idempotencyKey` wasn't 1–128 visible ASCII characters |
| `missing_api_key` | No API key was supplied or found in `LAMUN_API_KEY` |

## Request options

Every `mail` method accepts an optional second argument:

```ts
interface RequestOptions {
  signal?: AbortSignal;   // cancel the request
  timeoutMs?: number;     // override the client's default timeout
  requestId?: string;     // sent as X-Request-Id, for correlating logs
}

interface SendOptions extends RequestOptions {
  idempotencyKey?: string; // see "Retrying safely" above
}
```

```ts
const controller = new AbortController();
setTimeout(() => controller.abort(), 10_000);

await lamun.mail.send(input, { signal: controller.signal, timeoutMs: 10_000 });
```

## License

MIT

### Campaign unsubscribe

Pass a recipient-specific HTTPS URL on each `mail.send` call. The API
adds both RFC 8058 message headers. Include a visible link in the body too.

```ts
await lamun.mail.send({
  to: recipient.email,
  subject: "Newsletter",
  text: `Newsletter content\n\nUnsubscribe: ${unsubscribeUrl}`,
  unsubscribeUrl,
}, { idempotencyKey: `newsletter-${campaign.id}-${recipient.id}` });
```

Generate and persist an opaque or signed URL for each subscription. Your endpoint
must accept a form POST containing `List-Unsubscribe=One-Click` without login,
record the opt-out idempotently, and skip opted-out recipients on future sends.
A GET from the visible link should show a confirmation page so link scanners do
not unsubscribe people. Use one recipient per call and omit cc and bcc.

For command-based sends, `result.messageId` is the public tracking ID and
`result.sendId` is the underlying command UUID. Use `mail.getMessageStatus(result.messageId)`
to poll. A queued receipt confirms acceptance by Lamun. Store the original
idempotency key and request ID for reconciliation if the outcome is uncertain.
