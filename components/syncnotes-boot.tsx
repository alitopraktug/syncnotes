"use client";

import { useEffect, useState } from "react";
import { CloudOff, Loader2 } from "lucide-react";
import { readMeta, writeMeta } from "@/lib/client-db";
import { SyncNotesApp } from "./syncnotes-app";

type User = { userId: string; displayName: string; email: string };

export function SyncNotesBoot() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      let cached: string | null = null;
      try {
        cached = await readMeta("last-authenticated-user");
      } catch {
        setError("Tarayıcı yerel depolamayı açamadı. Notları güvenle saklamak için bu siteye depolama izni ver.");
        setReady(true);
        return;
      }
      let cachedUser: User | null = null;
      if (cached) {
        try {
          const candidate = JSON.parse(cached) as User;
          if (candidate.userId && candidate.email) cachedUser = candidate;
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
          } else if (response.status === 401) {
            setNeedsSignIn(true);
          } else {
            setUser(cachedUser);
            if (!cachedUser) setError("Hesabına şu anda ulaşılamıyor. Lütfen yeniden dene.");
          }
        } catch {
          // The cached identity keeps the already-authorized device usable offline.
          setUser(cachedUser);
        }
      } else {
        setUser(cachedUser);
      }
      setReady(true);
    })();
  }, []);

  if (user) return <SyncNotesApp key={user.userId} user={user} />;

  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f1ea] p-6 text-center text-[#20201e]">
      <div>
        {ready ? <CloudOff className="mx-auto size-8 text-[#8a4c2b]" /> : <Loader2 className="mx-auto size-8 animate-spin text-[#1e2f50]" />}
        <h1 className="mt-4 text-xl font-semibold">{!ready ? "SyncNotes hazırlanıyor" : needsSignIn ? "Notlarına erişmek için giriş yap" : error ? "SyncNotes açılamadı" : "İlk açılış için bağlantı gerekli"}</h1>
        <p className="mt-2 max-w-sm text-[#716d65]">{error || (needsSignIn ? "Oturumunu açtıktan sonra bu cihazda çevrimdışı da çalışabilirsin." : ready ? "Bu cihaz bir kez hesabınla açıldıktan sonra internetsiz de çalışır." : "Cihazındaki güvenli not alanı yükleniyor.")}</p>
        {needsSignIn ? (
          <a href="/signin-with-chatgpt?return_to=%2F" target="_top" className="mt-5 inline-flex rounded-xl bg-[#1e2f50] px-5 py-3 font-semibold text-white">Giriş yap</a>
        ) : ready ? (
          <button onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-[#1e2f50] px-5 py-3 font-semibold text-white">Yeniden dene</button>
        ) : null}
      </div>
    </main>
  );
}
