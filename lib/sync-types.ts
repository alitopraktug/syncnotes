export type NoteSnapshot = {
  id: string;
  title: string;
  content: string;
  version: number;
  deletedAt: string | null;
  updatedAt: string;
  updatedByDevice: string;
};

export type PendingOperation = {
  id: string;
  ownerId: string;
  deviceId: string;
  noteId: string;
  action: "create" | "update" | "delete" | "restore";
  baseVersion: number;
  payload: { title: string; content: string };
  createdAt: string;
  attempts: number;
  nextAttemptAt: number;
};

export type NoteConflict = {
  local: Pick<NoteSnapshot, "title" | "content" | "updatedAt">;
  server: NoteSnapshot;
};

export type LocalNote = NoteSnapshot & {
  key: string;
  ownerId: string;
  deviceId: string;
  dirty: boolean;
  conflict: NoteConflict | null;
};

export type OperationResult =
  | { operationId: string; status: "applied"; note: NoteSnapshot }
  | { operationId: string; status: "conflict"; noteId: string; server: NoteSnapshot };

export type SyncResponse = {
  results: OperationResult[];
  notes: NoteSnapshot[];
  serverTime: string;
};

export type HistoryEntry = NoteSnapshot & { seq: number; deleted: boolean };
