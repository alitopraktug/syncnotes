import { z } from "zod";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getRawDb, routeError } from "@/lib/server-db";
import { evaluateWrite } from "@/lib/sync-rules";
import type { NoteSnapshot, OperationResult } from "@/lib/sync-types";

const operationSchema = z.object({
  id: z.string().min(8).max(100),
  noteId: z.string().min(8).max(100),
  action: z.enum(["create", "update", "delete", "restore"]),
  baseVersion: z.number().int().min(0),
  payload: z.object({
    title: z.string().max(300),
    content: z.string().max(200_000),
  }),
  createdAt: z.string(),
});

const requestSchema = z.object({
  deviceId: z.string().min(2).max(100),
  operations: z.array(operationSchema).max(100),
});

type NoteRow = {
  id: string;
  title: string;
  content: string;
  version: number;
  deleted_at: string | null;
  updated_at: string;
  updated_by_device: string;
};

function snapshot(row: NoteRow): NoteSnapshot {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    version: row.version,
    deletedAt: row.deleted_at,
    updatedAt: row.updated_at,
    updatedByDevice: row.updated_by_device,
  };
}

async function findNote(db: D1Database, ownerId: string, noteId: string) {
  return db
    .prepare(
      `SELECT id, title, content, version, deleted_at, updated_at, updated_by_device
       FROM notes WHERE owner_id = ?1 AND id = ?2`,
    )
    .bind(ownerId, noteId)
    .first<NoteRow>();
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Oturum gerekli." }, { status: 401 });

  try {
    const parsed = requestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return Response.json({ error: "Geçersiz eşitleme isteği.", details: parsed.error.flatten() }, { status: 400 });
    }

    const db = getRawDb();
    const results: OperationResult[] = [];

    for (const operation of parsed.data.operations) {
      const replay = await db
        .prepare("SELECT result_json FROM sync_operations WHERE owner_id = ?1 AND operation_id = ?2")
        .bind(user.userId, operation.id)
        .first<{ result_json: string }>();
      if (replay) {
        results.push(JSON.parse(replay.result_json) as OperationResult);
        continue;
      }

      const current = await findNote(db, user.userId, operation.noteId);
      const decision = evaluateWrite(current ? snapshot(current) : null, operation.action, operation.baseVersion);

      if (decision !== "apply") {
        if (!current) {
          return Response.json({ error: "Not artık sunucuda bulunmuyor." }, { status: 409 });
        }
        const result: OperationResult = {
          operationId: operation.id,
          status: "conflict",
          noteId: operation.noteId,
          server: snapshot(current),
        };
        await db
          .prepare(
            `INSERT OR IGNORE INTO sync_operations
             (owner_id, operation_id, note_id, result_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)`,
          )
          .bind(user.userId, operation.id, operation.noteId, JSON.stringify(result), new Date().toISOString())
          .run();
        results.push(result);
        continue;
      }

      const now = new Date().toISOString();
      const nextVersion = (current?.version ?? 0) + 1;
      const deletedAt = operation.action === "delete" ? now : null;
      const nextNote: NoteSnapshot = {
        id: operation.noteId,
        title: operation.payload.title,
        content: operation.payload.content,
        version: nextVersion,
        deletedAt,
        updatedAt: now,
        updatedByDevice: parsed.data.deviceId,
      };
      const result: OperationResult = { operationId: operation.id, status: "applied", note: nextNote };

      try {
        await db.batch([
          db
            .prepare(
              `INSERT INTO notes
               (owner_id, id, title, content, version, deleted_at, updated_at, updated_by_device)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
               ON CONFLICT(owner_id, id) DO UPDATE SET
                 title = excluded.title,
                 content = excluded.content,
                 version = excluded.version,
                 deleted_at = excluded.deleted_at,
                 updated_at = excluded.updated_at,
                 updated_by_device = excluded.updated_by_device`,
            )
            .bind(user.userId, nextNote.id, nextNote.title, nextNote.content, nextNote.version, nextNote.deletedAt, nextNote.updatedAt, nextNote.updatedByDevice),
          db
            .prepare(
              `INSERT INTO note_versions
               (owner_id, note_id, version, title, content, deleted, created_at, device_id)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
            )
            .bind(user.userId, nextNote.id, nextNote.version, nextNote.title, nextNote.content, nextNote.deletedAt ? 1 : 0, nextNote.updatedAt, nextNote.updatedByDevice),
          db
            .prepare(
              `INSERT INTO sync_operations
               (owner_id, operation_id, note_id, result_json, created_at)
               VALUES (?1, ?2, ?3, ?4, ?5)`,
            )
            .bind(user.userId, operation.id, operation.noteId, JSON.stringify(result), now),
        ]);
        results.push(result);
      } catch (error) {
        const duplicate = await db
          .prepare("SELECT result_json FROM sync_operations WHERE owner_id = ?1 AND operation_id = ?2")
          .bind(user.userId, operation.id)
          .first<{ result_json: string }>();
        if (!duplicate) throw error;
        results.push(JSON.parse(duplicate.result_json) as OperationResult);
      }
    }

    const rows = await db
      .prepare(
        `SELECT id, title, content, version, deleted_at, updated_at, updated_by_device
         FROM notes WHERE owner_id = ?1 ORDER BY updated_at DESC`,
      )
      .bind(user.userId)
      .all<NoteRow>();

    return Response.json({
      results,
      notes: rows.results.map(snapshot),
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    return routeError(error);
  }
}
