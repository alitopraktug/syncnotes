"use client";

import {
  applySyncResponse,
  listOperations,
  noteKey,
  postponeOperations,
  putLocalNote,
  saveDraft,
} from "./client-db";
import type { LocalNote, NoteSnapshot, PendingOperation, SyncResponse } from "./sync-types";

export function newId(prefix: string) {
  return `${prefix}_${crypto.randomUUID()}`;
}

export async function saveLocalChange(args: {
  ownerId: string;
  deviceId: string;
  note: LocalNote;
  action: PendingOperation["action"];
}) {
  const now = new Date().toISOString();
  const local: LocalNote = {
    ...args.note,
    key: noteKey(args.ownerId, args.deviceId, args.note.id),
    ownerId: args.ownerId,
    deviceId: args.deviceId,
    updatedAt: now,
    updatedByDevice: args.deviceId,
    deletedAt: args.action === "delete" ? now : args.action === "restore" ? null : args.note.deletedAt,
    dirty: true,
  };
  await saveDraft(local, {
    id: newId("op"),
    ownerId: args.ownerId,
    deviceId: args.deviceId,
    noteId: local.id,
    action: args.action,
    baseVersion: local.version,
    payload: { title: local.title, content: local.content },
    createdAt: now,
    attempts: 0,
    nextAttemptAt: 0,
  });
  return local;
}

function fromServer(ownerId: string, deviceId: string, note: NoteSnapshot): LocalNote {
  return {
    ...note,
    key: noteKey(ownerId, deviceId, note.id),
    ownerId,
    deviceId,
    dirty: false,
    conflict: null,
  };
}

const activeSyncs = new Map<string, Promise<SyncResponse>>();

export function synchronize(ownerId: string, deviceId: string): Promise<SyncResponse> {
  const key = JSON.stringify([ownerId, deviceId]);
  const active = activeSyncs.get(key);
  if (active) return active;
  const task = synchronizeOnce(ownerId, deviceId).finally(() => activeSyncs.delete(key));
  activeSyncs.set(key, task);
  return task;
}

async function synchronizeOnce(ownerId: string, deviceId: string): Promise<SyncResponse> {
  const pending = await listOperations(ownerId, deviceId);
  const due = pending.filter((operation) => operation.nextAttemptAt <= Date.now()).slice(0, 100);

  try {
    const response = await fetch("/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deviceId,
        operations: due.map(({ ownerId: _ownerId, deviceId: _deviceId, attempts: _attempts, nextAttemptAt: _nextAttemptAt, ...operation }) => operation),
      }),
    });
    if (!response.ok) throw new Error(`Eşitleme başarısız (${response.status}).`);
    const data = (await response.json()) as SyncResponse;

    await applySyncResponse(ownerId, deviceId, data);
    return data;
  } catch (error) {
    await postponeOperations(due);
    throw error;
  }
}

export async function resolveConflict(args: {
  ownerId: string;
  deviceId: string;
  note: LocalNote;
  title: string;
  content: string;
  useServerOnly?: boolean;
}) {
  const server = args.note.conflict?.server;
  if (!server) return args.note;
  if (args.useServerOnly) {
    const clean = fromServer(args.ownerId, args.deviceId, server);
    await putLocalNote(clean);
    return clean;
  }
  const base: LocalNote = {
    ...args.note,
    title: args.title,
    content: args.content,
    version: server.version,
    deletedAt: server.deletedAt,
    conflict: null,
  };
  return saveLocalChange({ ownerId: args.ownerId, deviceId: args.deviceId, note: base, action: server.deletedAt ? "restore" : "update" });
}
