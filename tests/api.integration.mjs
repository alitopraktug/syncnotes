import assert from "node:assert/strict";

// Run only against the local dev server. Uses a uniquely named test note.
const origin = "http://localhost:5173";
const login = await fetch(`${origin}/signin-with-chatgpt?return_to=%2F`, { redirect: "manual" });
const cookie = login.headers.get("set-cookie")?.split(";")[0];
assert.ok(cookie, "Local development sign-in must be available");
const headers = { "content-type": "application/json", cookie };
const noteId = `test_${crypto.randomUUID()}`;
const operation = (action, baseVersion, content) => ({
  id: `op_${crypto.randomUUID()}`, noteId, action, baseVersion,
  payload: { title: "API integration test", content }, createdAt: new Date().toISOString(),
});
async function sync(operations, deviceId = "integration-phone") {
  const response = await fetch(`${origin}/api/sync`, {
    method: "POST", headers, body: JSON.stringify({ deviceId, operations }),
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}
const unauthenticated = await fetch(`${origin}/api/sync`, {
  method: "POST", headers: { "content-type": "application/json", "oai-authenticated-user-id": "forged", "oai-authenticated-user-email": "forged@example.test" },
  body: JSON.stringify({ deviceId: "forged-device", operations: [] }),
});
assert.equal(unauthenticated.status, 401);
console.log("PASS: unauthenticated / forged-header request rejected");

const create = operation("create", 0, "Initial");
assert.equal((await sync([create])).results[0].note.version, 1);
assert.equal((await sync([create])).results[0].note.version, 1);
console.log("PASS: create + duplicate delivery is idempotent");
assert.equal((await sync([operation("update", 1, "Phone edit")])).results[0].note.version, 2);
const conflict = (await sync([operation("update", 1, "Laptop edit")], "integration-laptop")).results[0];
assert.equal(conflict.status, "conflict");
assert.equal(conflict.server.content, "Phone edit");
console.log("PASS: stale device edit returns conflict");
assert.equal((await sync([operation("update", 2, "Phone edit + Laptop edit")])).results[0].note.version, 3);
assert.ok((await sync([operation("delete", 3, "Phone edit + Laptop edit")])).results[0].note.deletedAt);
assert.equal((await sync([operation("update", 4, "Cannot resurrect")])).results[0].status, "conflict");
console.log("PASS: deletion tombstone cannot be revived by update");
const restored = (await sync([operation("restore", 4, "Initial")])).results[0].note;
assert.equal(restored.version, 5);
assert.equal(restored.deletedAt, null);
const historyResponse = await fetch(`${origin}/api/history?noteId=${noteId}`, { headers });
const { history } = await historyResponse.json();
assert.deepEqual(history.map((entry) => entry.version), [5, 4, 3, 2, 1]);
assert.equal(history[2].content, "Phone edit + Laptop edit");
console.log("PASS: explicit restore adds a version and retains history");
// Soft-delete the test note; retained history makes the test reversible.
await sync([operation("delete", 5, "Initial")]);
console.log("Integration checks complete; test note moved to trash.");
