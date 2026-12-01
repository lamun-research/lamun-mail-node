# Changelog

All notable changes to this project will be documented in this file.

## [0.2.1]

- Expose command tracking IDs and partial or ambiguous delivery states. Reject send receipts missing a public tracking ID.

## [0.2.0]

- Add the optional recipient-specific HTTPS `unsubscribeUrl` field to `mail.send` for campaign emails. Requires API support for one-click unsubscribe.

## [0.1.0]

- Initial scaffold of the `@lamun.my.id/mail-node` package.
- HTTP client and `LamunError` error model for the Lamun Mail Public API,
  with timeouts, aborts, and `{ success, data }` envelope handling.
- `mail.send`, `mail.sendTemplate`, and `mail.getMessageStatus`, with
  automatic idempotency key generation for safe retries.
- `toAttachment` helper for building attachments from `Buffer`/`Uint8Array`.
- Finalized public export surface (`Lamun`, `LamunError`, `toAttachment`,
  and all caller-facing types); dual ESM/CommonJS build with source maps
  and TypeScript declarations.
- Usage documentation in `README.md`.
