import { test } from "node:test";
import assert from "node:assert/strict";
import { toAttachment } from "../src/attachment.js";

test("toAttachment() base64-encodes bytes with a correct round trip", () => {
  const bytes = new Uint8Array([0, 1, 2, 253, 254, 255, 65, 66, 67]);
  const attachment = toAttachment("data.bin", bytes);

  assert.equal(attachment.filename, "data.bin");
  assert.equal(typeof attachment.content, "string");
  const decoded = Buffer.from(attachment.content, "base64");
  assert.deepEqual(new Uint8Array(decoded), bytes);
});

test("toAttachment() accepts a Node Buffer as input", () => {
  const buf = Buffer.from("hello world", "utf8");
  const attachment = toAttachment("hello.txt", buf);

  assert.equal(Buffer.from(attachment.content, "base64").toString("utf8"), "hello world");
});

test("toAttachment() omits contentType and cid when not provided", () => {
  const attachment = toAttachment("plain.txt", new Uint8Array([1, 2, 3]));

  assert.equal("contentType" in attachment, false);
  assert.equal("cid" in attachment, false);
});

test("toAttachment() passes through contentType and cid when provided", () => {
  const attachment = toAttachment("logo.png", new Uint8Array([1, 2, 3]), {
    contentType: "image/png",
    cid: "logo123",
  });

  assert.equal(attachment.contentType, "image/png");
  assert.equal(attachment.cid, "logo123");
});

test("toAttachment() round-trips an empty byte array", () => {
  const attachment = toAttachment("empty.bin", new Uint8Array([]));
  assert.equal(attachment.content, "");
});
