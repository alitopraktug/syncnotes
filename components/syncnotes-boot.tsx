"use client";

import { useEffect, useState } from "react";
import { CloudOff, Loader2 } from "lucide-react";
import { readMeta, writeMeta } from "@/lib/client-db";
import { SyncNotesApp } from "./syncnotes-app";

type User = { userId: string; displayName: string; email: string };

export function SyncNotesBoot() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void (async () => {
      const cached = await readMeta("last-authenticated-user");
      if (cached) {
        try {
          setUser(JSON.parse(cached) as User);
        } catch {
          // Ignore corrupt device metadata and refresh it from the authenticated API.
        }
      }

      if (navigator.onLine) {
        try {
          const response = await fetch("/api/session", { cache: "no-store" });
          if (response.ok) {
            const current = (await response.json()) as User;
            setUser(current);
            await writeMeta("last-authenticated-user", JSON.stringify(current));
          }
        } catch {
          // The cached identity keeps the already-authorized device usable offline.
        }
      }
      setReady(true);
    })();
  }, []);

  if (user) return <SyncNotesApp user={user} />;

  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f1ea] p-6 text-center text-[#20201e]">
      <div>
        {ready ? <CloudOff className="mx-auto size-8 text-[#8a4c2b]" /> : <Loader2 className="mx-auto size-8 animate-spin text-[#1e2f50]" />}
        <h1 className="mt-4 text-xl font-semibold">{ready ? "İlk açılış için bağlantı gerekli" : "SyncNotes hazırlanıyor"}</h1>
        <p className="mt-2 max-w-sm text-[#716d65]">{ready ? "Bu cihaz bir kez hesabınla açıldıktan sonra internetsiz de çalışır." : "Cihazındaki güvenli not alanı yükleniyor."}</p>
      </div>
    </main>
  );
}
