import assert from "node:assert/strict";
import test from "node:test";
import { evaluateWrite } from "../lib/sync-rules.ts";

test("yeni not yalnızca sunucuda yoksa oluşturulur", () => {
  assert.equal(evaluateWrite(null, "create", 0), "apply");
  assert.equal(evaluateWrite({ version: 2, deletedAt: null }, "create", 0), "conflict");
});

test("eski taban sürümle gelen düzenleme çakışma üretir", () => {
  assert.equal(evaluateWrite({ version: 4, deletedAt: null }, "update", 3), "conflict");
  assert.equal(evaluateWrite({ version: 4, deletedAt: null }, "update", 4), "apply");
});

test("tombstone sıradan bir güncellemeyle diriltilemez", () => {
  const tombstone = { version: 7, deletedAt: "2026-09-27T12:00:00.000Z" };
  assert.equal(evaluateWrite(tombstone, "update", 7), "conflict");
  assert.equal(evaluateWrite(tombstone, "restore", 7), "apply");
});

test("silme de iyimser sürüm kontrolüne tabidir", () => {
  assert.equal(evaluateWrite(null, "delete", 0), "apply");
  assert.equal(evaluateWrite({ version: 3, deletedAt: null }, "delete", 2), "conflict");
  assert.equal(evaluateWrite({ version: 3, deletedAt: null }, "delete", 3), "apply");
});
