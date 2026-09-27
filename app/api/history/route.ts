import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getRawDb, routeError } from "@/lib/server-db";

type VersionRow = {
  seq: number;
  note_id: string;
  version: number;
  title: string;
  content: string;
  deleted: number;
  created_at: string;
  device_id: string;
};

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Oturum gerekli." }, { status: 401 });
  const noteId = new URL(request.url).searchParams.get("noteId");
  if (!noteId) return Response.json({ error: "noteId gerekli." }, { status: 400 });

  try {
    const rows = await getRawDb()
      .prepare(
        `SELECT seq, note_id, version, title, content, deleted, created_at, device_id
         FROM note_versions
         WHERE owner_id = ?1 AND note_id = ?2
         ORDER BY version DESC LIMIT 100`,
      )
      .bind(user.userId, noteId)
      .all<VersionRow>();

    return Response.json({
      history: rows.results.map((row) => ({
        seq: row.seq,
        id: row.note_id,
        version: row.version,
        title: row.title,
        content: row.content,
        deleted: Boolean(row.deleted),
        deletedAt: row.deleted ? row.created_at : null,
        updatedAt: row.created_at,
        updatedByDevice: row.device_id,
      })),
    });
  } catch (error) {
    return routeError(error);
  }
}
