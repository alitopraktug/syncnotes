"use client";

import type { LocalNote, PendingOperation, SyncResponse } from "./sync-types";

const DB_NAME = "syncnotes-local-v1";
const DB_VERSION = 1;
const NOTES = "notes";
const OPERATIONS = "operations";
const META = "meta";

type MetaRow = { key: string; value: string };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(NOTES)) {
        const notes = db.createObjectStore(NOTES, { keyPath: "key" });
        notes.createIndex("scope", ["ownerId", "deviceId"]);
      }
      if (!db.objectStoreNames.contains(OPERATIONS)) {
        const operations = db.createObjectStore(OPERATIONS, { keyPath: "id" });
        operations.createIndex("scope", ["ownerId", "deviceId"]);
      }
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function noteKey(ownerId: string, deviceId: string, noteId: string) {
  return `${ownerId}::${deviceId}::${noteId}`;
}

export async function listLocalNotes(ownerId: string, deviceId: string): Promise<LocalNote[]> {
  const db = await openDb();
  const tx = db.transaction(NOTES, "readonly");
  const rows = await requestResult(tx.objectStore(NOTES).index("scope").getAll([ownerId, deviceId]));
  await txDone(tx);
  return (rows as LocalNote[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getLocalNote(ownerId: string, deviceId: string, noteId: string): Promise<LocalNote | undefined> {
  const db = await openDb();
  const tx = db.transaction(NOTES, "readonly");
  const row = await requestResult(tx.objectStore(NOTES).get(noteKey(ownerId, deviceId, noteId)));
  await txDone(tx);
  return row as LocalNote | undefined;
}

export async function putLocalNote(note: LocalNote): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(NOTES, "readwrite");
  tx.objectStore(NOTES).put(note);
  await txDone(tx);
}

export async function putLocalNotes(notes: LocalNote[]): Promise<void> {
  if (!notes.length) return;
  const db = await openDb();
  const tx = db.transaction(NOTES, "readwrite");
  for (const note of notes) tx.objectStore(NOTES).put(note);
  await txDone(tx);
}

export async function queueOperation(operation: PendingOperation): Promise<void> {
  const existing = await listOperations(operation.ownerId, operation.deviceId);
  const db = await openDb();
  const tx = db.transaction(OPERATIONS, "readwrite");
  const store = tx.objectStore(OPERATIONS);
  for (const row of existing) {
    if (row.noteId === operation.noteId) store.delete(row.id);
  }
  store.put(operation);
  await txDone(tx);
}

// Persist the visible draft and its outbox entry together, including when two
// tabs write concurrently. A crash cannot leave a draft without a queued write.
export async function saveDraft(note: LocalNote, operation: PendingOperation): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([NOTES, OPERATIONS], "readwrite");
  const done = txDone(tx);
  const store = tx.objectStore(OPERATIONS);
  const existing = await requestResult(store.index("scope").getAll([note.ownerId, note.deviceId])) as PendingOperation[];
  for (const row of existing) if (row.noteId === note.id) store.delete(row.id);
  tx.objectStore(NOTES).put(note);
  store.put(operation);
  await done;
  db.close();
}

export async function applySyncResponse(ownerId: string, deviceId: string, data: SyncResponse): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([NOTES, OPERATIONS], "readwrite");
  const done = txDone(tx);
  const notes = tx.objectStore(NOTES);
  const operations = tx.objectStore(OPERATIONS);
  const [localRows, pendingRows] = await Promise.all([
    requestResult(notes.index("scope").getAll([ownerId, deviceId])),
    requestResult(operations.index("scope").getAll([ownerId, deviceId])),
  ]);
  const local = new Map((localRows as LocalNote[]).map((note) => [note.id, note]));
  const pending = pendingRows as PendingOperation[];
  for (const result of data.results) {
    // A newer edit may have replaced this operation while the request was in
    // flight. Never overwrite that draft or remove its new operation ID.
    if (!pending.some((operation) => operation.id === result.operationId)) continue;
    const remote = result.status === "applied" ? result.note : result.server;
    const current = local.get(remote.id);
    if (result.status === "applied") {
      local.set(remote.id, { ...remote, key: noteKey(ownerId, deviceId, remote.id), ownerId, deviceId, dirty: false, conflict: null });
    } else if (current) {
      local.set(remote.id, { ...current, dirty: false, conflict: {
        local: { title: current.title, content: current.content, updatedAt: current.updatedAt },
        server: remote,
      } });
    }
    operations.delete(result.operationId);
  }
  for (const remote of data.notes) {
    const current = local.get(remote.id);
    if (!current || (!current.dirty && !current.conflict && remote.version >= current.version)) {
      local.set(remote.id, { ...remote, key: noteKey(ownerId, deviceId, remote.id), ownerId, deviceId, dirty: false, conflict: null });
    }
  }
  for (const note of local.values()) notes.put(note);
  await done;
  db.close();
}

export async function listOperations(ownerId: string, deviceId: string): Promise<PendingOperation[]> {
  const db = await openDb();
  const tx = db.transaction(OPERATIONS, "readonly");
  const rows = await requestResult(tx.objectStore(OPERATIONS).index("scope").getAll([ownerId, deviceId]));
  await txDone(tx);
  return (rows as PendingOperation[]).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removeOperations(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openDb();
  const tx = db.transaction(OPERATIONS, "readwrite");
  for (const id of ids) tx.objectStore(OPERATIONS).delete(id);
  await txDone(tx);
}

export async function postponeOperations(operations: PendingOperation[]): Promise<void> {
  if (!operations.length) return;
  const db = await openDb();
  const tx = db.transaction(OPERATIONS, "readwrite");
  const done = txDone(tx);
  for (const operation of operations) {
    const existing = await requestResult(tx.objectStore(OPERATIONS).get(operation.id));
    if (!existing) continue;
    const attempts = operation.attempts + 1;
    tx.objectStore(OPERATIONS).put({
      ...operation,
      attempts,
      nextAttemptAt: Date.now() + Math.min(60_000, 1_000 * 2 ** Math.min(attempts, 6)),
    });
  }
  await done;
}

export async function readMeta(key: string): Promise<string | null> {
  const db = await openDb();
  const tx = db.transaction(META, "readonly");
  const row = (await requestResult(tx.objectStore(META).get(key))) as MetaRow | undefined;
  await txDone(tx);
  return row?.value ?? null;
}

export async function writeMeta(key: string, value: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, "readwrite");
  tx.objectStore(META).put({ key, value } satisfies MetaRow);
  await txDone(tx);
}
