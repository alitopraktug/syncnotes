"use client";

import type { LocalNote, PendingOperation } from "./sync-types";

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
  for (const operation of operations) {
    const attempts = operation.attempts + 1;
    tx.objectStore(OPERATIONS).put({
      ...operation,
      attempts,
      nextAttemptAt: Date.now() + Math.min(60_000, 1_000 * 2 ** Math.min(attempts, 6)),
    });
  }
  await txDone(tx);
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
