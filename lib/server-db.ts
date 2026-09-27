import { env } from "cloudflare:workers";

export function getRawDb(): D1Database {
  if (!env.DB) throw new Error("SyncNotes veritabanı şu anda kullanılamıyor.");
  return env.DB;
}

export function routeError(error: unknown) {
  const message = error instanceof Error ? error.message : "Beklenmeyen bir hata oluştu.";
  const missingSchema = message.includes("no such table");
  return Response.json(
    { error: missingSchema ? "Eşitleme veritabanı henüz hazırlanmadı." : message },
    { status: 500 },
  );
}
