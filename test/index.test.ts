import { test } from "node:test";
import assert from "node:assert/strict";
import * as pkg from "../src/index.js";

test("index.ts exports the full public surface: Lamun, LamunError, toAttachment", () => {
  assert.equal(typeof pkg.Lamun, "function");
  assert.equal(typeof pkg.LamunError, "function");
  assert.equal(typeof pkg.toAttachment, "function");
});

test("index.ts does not export internal plumbing types/values", () => {
  const exported = new Set(Object.keys(pkg));
  // Only runtime values show up as keys (types are erased), but guard against
  // anything internal accidentally being exported as a value too.
  assert.equal(exported.has("LamunRequestInit"), false);
  assert.equal(exported.has("LamunRequestResult"), false);
  assert.equal(exported.has("LamunErrorOptions"), false);
  assert.equal(exported.has("LamunResponseMeta"), false);
  assert.deepEqual([...exported].sort(), ["Lamun", "LamunError", "toAttachment"]);
});
