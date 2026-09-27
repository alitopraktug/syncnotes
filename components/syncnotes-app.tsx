"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArchiveRestore,
  Cloud,
  CloudOff,
  FilePlus2,
  History,
  Laptop2,
  Menu,
  MoreHorizontal,
  RefreshCw,
  Search,
  Trash2,
  Undo2,
  Wifi,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Toaster } from "@/components/ui/sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { listLocalNotes, listOperations, noteKey, putLocalNote } from "@/lib/client-db";
import { newId, resolveConflict, saveLocalChange, synchronize } from "@/lib/sync-engine";
import type { HistoryEntry, LocalNote } from "@/lib/sync-types";
import { SyncDemo } from "./sync-demo";

type User = { userId: string; displayName: string; email: string };

function shortDate(value: string) {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}

function deviceLabel(deviceId: string) {
  if (deviceId.includes("phone")) return "Telefon";
  if (deviceId.includes("laptop")) return "Bilgisayar";
  return "Bu cihaz";
}

export function SyncNotesApp({ user }: { user: User }) {
  const [deviceId, setDeviceId] = useState("");
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [mergeTitle, setMergeTitle] = useState("");
  const [mergeContent, setMergeContent] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncingRef = useRef(false);

  const visibleNotes = useMemo(
    () =>
      notes
        .filter((note) => !note.deletedAt)
        .filter((note) => `${note.title} ${note.content}`.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr")))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [notes, query],
  );
  const deletedNotes = useMemo(
    () => notes.filter((note) => note.deletedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [notes],
  );
  const selected = notes.find((note) => note.id === selectedId) ?? visibleNotes[0];

  const refreshLocal = useCallback(
    async (activeDevice = deviceId) => {
      if (!activeDevice) return;
      const [localNotes, pending] = await Promise.all([
        listLocalNotes(user.userId, activeDevice),
        listOperations(user.userId, activeDevice),
      ]);
      setNotes(localNotes);
      setPendingCount(pending.length);
      const first = localNotes.find((note) => !note.deletedAt);
      setSelectedId((current) => current || first?.id || "");
    },
    [deviceId, user.userId],
  );

  const syncNow = useCallback(
    async (activeDevice = deviceId, quiet = false) => {
      if (!activeDevice || !navigator.onLine || syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      try {
        await synchronize(user.userId, activeDevice);
        await refreshLocal(activeDevice);
        if (!quiet) toast.success("Notlar eşitlendi");
      } catch {
        if (!quiet) toast.error("Şu an eşitlenemedi; değişiklikler cihazda güvende.");
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [deviceId, refreshLocal, user.userId],
  );

  useEffect(() => {
    const stored = window.localStorage.getItem("syncnotes-device-id");
    const activeDevice = stored ?? newId("device");
    window.localStorage.setItem("syncnotes-device-id", activeDevice);
    setDeviceId(activeDevice);
    setOnline(navigator.onLine);

    const reload = async () => {
      const [localNotes, pending] = await Promise.all([
        listLocalNotes(user.userId, activeDevice),
        listOperations(user.userId, activeDevice),
      ]);
      setNotes(localNotes);
      setPendingCount(pending.length);
      const first = localNotes.find((note) => !note.deletedAt);
      setSelectedId((current) => current || first?.id || "");
    };

    const backgroundSync = async () => {
      if (!navigator.onLine) return;
      try {
        await synchronize(user.userId, activeDevice);
        await reload();
      } catch {
        // The queued operation remains durable and will be retried later.
      }
    };

    void (async () => {
      let local = await listLocalNotes(user.userId, activeDevice);
      if (!local.length) {
        const welcome: LocalNote = {
          key: noteKey(user.userId, activeDevice, newId("note")),
          ownerId: user.userId,
          deviceId: activeDevice,
          id: "",
          title: "SyncNotes’a hoş geldin",
          content:
            "Bu not önce cihazına kaydedilir. İnternet kesilirse düzenlemeye devam edebilirsin; bağlantı geldiğinde değişikliklerin güvenle eşitlenir.\n\nSağ üstteki “İki cihaz demosu” ile gerçek çakışma akışını deneyebilirsin.",
          version: 0,
          deletedAt: null,
          updatedAt: new Date().toISOString(),
          updatedByDevice: activeDevice,
          dirty: true,
          conflict: null,
        };
        welcome.id = welcome.key.split("::").at(-1)!;
        await saveLocalChange({ ownerId: user.userId, deviceId: activeDevice, note: welcome, action: "create" });
        local = await listLocalNotes(user.userId, activeDevice);
      }
      setNotes(local);
      const first = local.find((note) => !note.deletedAt);
      if (first) setSelectedId(first.id);
      await backgroundSync();
    })();

    const handleOnline = () => {
      setOnline(true);
      void backgroundSync();
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const interval = window.setInterval(() => void backgroundSync(), 15_000);
    if ("serviceWorker" in navigator) {
      // On localhost the worker retires the old cache and unregisters itself.
      void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        toast.info("Çevrimdışı açılış hazırlanamadı; notların cihazda saklanmaya devam ediyor.");
      });
    }
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.clearInterval(interval);
    };
  }, [user.userId]);

  useEffect(() => {
    if (selected?.conflict) {
      setMergeTitle(selected.conflict.local.title);
      setMergeContent(selected.conflict.local.content);
      setConflictOpen(true);
    }
  }, [selected?.conflict, selected?.id]);

  function scheduleSave(next: LocalNote) {
    setNotes((current) => current.map((note) => (note.id === next.id ? { ...next, dirty: true } : note)));
    // Save immediately; only debounce the network request. Switching notes must
    // never cancel another note's pending disk write.
    void (async () => {
      try {
        await saveLocalChange({
          ownerId: user.userId,
          deviceId,
          note: next,
          action: next.version === 0 ? "create" : "update",
        });
        setPendingCount((await listOperations(user.userId, deviceId)).length);
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          if (navigator.onLine) void syncNow(deviceId, true);
        }, 500);
      } catch {
        toast.error("Cihaza kaydedilemedi. Metnini kopyalayarak koru ve depolama alanını kontrol et.");
      }
    })();
  }

  async function createNote(initialTitle = "Başlıksız not", initialContent = "") {
    const id = newId("note");
    const now = new Date().toISOString();
    const note: LocalNote = {
      key: noteKey(user.userId, deviceId, id),
      ownerId: user.userId,
      deviceId,
      id,
      title: initialTitle,
      content: initialContent,
      version: 0,
      deletedAt: null,
      updatedAt: now,
      updatedByDevice: deviceId,
      dirty: true,
      conflict: null,
    };
    await saveLocalChange({ ownerId: user.userId, deviceId, note, action: "create" });
    setSelectedId(id);
    await refreshLocal();
    if (navigator.onLine) void syncNow(deviceId, true);
    return id;
  }

  useEffect(() => {
    const context = document.modelContext;
    if (!context?.registerTool || !deviceId) return;
    const lifecycle = new AbortController();
    const report = () => undefined;
    try {
      void Promise.resolve(
        context.registerTool(
          {
            name: "create_note",
            title: "Not oluştur",
            description: "SyncNotes içinde yeni bir düz metin notu oluşturur ve görünür düzenleyicide açar.",
            inputSchema: {
              type: "object",
              properties: {
                title: { type: "string", maxLength: 300 },
                content: { type: "string", maxLength: 200000 },
              },
              required: ["title"],
              additionalProperties: false,
            },
            annotations: { readOnlyHint: false, untrustedContentHint: false },
            async execute(input) {
              const value = input as { title?: unknown; content?: unknown };
              if (typeof value?.title !== "string" || (value.content !== undefined && typeof value.content !== "string")) {
                throw new Error("title metin olmalı; content verilirse metin olmalı.");
              }
              const id = await createNote(value.title, typeof value.content === "string" ? value.content : "");
              return { id, status: "created" };
            },
          },
          { signal: lifecycle.signal },
        ),
      ).catch(report);
      void Promise.resolve(
        context.registerTool(
          {
            name: "list_notes",
            title: "Notları listele",
            description: "Bu cihazda görünen, silinmemiş SyncNotes notlarını listeler.",
            inputSchema: { type: "object", properties: {}, additionalProperties: false },
            annotations: { readOnlyHint: true, untrustedContentHint: true },
            execute() {
              return {
                notes: visibleNotes.map((note) => ({
                  id: note.id,
                  title: note.title,
                  updatedAt: note.updatedAt,
                  syncState: note.conflict ? "conflict" : note.dirty ? "pending" : "synced",
                })),
              };
            },
          },
          { signal: lifecycle.signal },
        ),
      ).catch(report);
    } catch {
      report();
    }
    return () => lifecycle.abort();
  }, [deviceId, visibleNotes]);

  async function deleteSelected() {
    if (!selected) return;
    await saveLocalChange({ ownerId: user.userId, deviceId, note: selected, action: "delete" });
    await refreshLocal();
    setSelectedId("");
    if (navigator.onLine) void syncNow(deviceId, true);
  }

  async function restoreDeleted() {
    if (!selected?.deletedAt) return;
    await saveLocalChange({
      ownerId: user.userId,
      deviceId,
      note: { ...selected, deletedAt: null },
      action: "restore",
    });
    await refreshLocal();
    if (navigator.onLine) void syncNow(deviceId, true);
    toast.success("Not geri yüklendi");
  }

  async function loadHistory() {
    if (!selected || !navigator.onLine) {
      toast.info("Sürüm geçmişi için bağlantı gerekli.");
      return;
    }
    const response = await fetch(`/api/history?noteId=${encodeURIComponent(selected.id)}`);
    if (!response.ok) {
      toast.error("Sürüm geçmişi yüklenemedi.");
      return;
    }
    const data = (await response.json()) as { history: HistoryEntry[] };
    setHistory(data.history);
    setHistoryOpen(true);
  }

  async function restoreVersion(version: HistoryEntry) {
    if (!selected) return;
    const restored = { ...selected, title: version.title, content: version.content, conflict: null };
    await saveLocalChange({ ownerId: user.userId, deviceId, note: restored, action: "restore" });
    await refreshLocal();
    setHistoryOpen(false);
    void syncNow(deviceId, true);
    toast.success(`Sürüm ${version.version} geri yüklendi`);
  }

  async function applyResolution(useServerOnly = false) {
    if (!selected) return;
    const resolved = await resolveConflict({
      ownerId: user.userId,
      deviceId,
      note: selected,
      title: mergeTitle,
      content: mergeContent,
      useServerOnly,
    });
    await putLocalNote(resolved);
    setConflictOpen(false);
    await refreshLocal();
    if (!useServerOnly) void syncNow(deviceId, true);
  }

  const status = !online
    ? { text: "Çevrimdışı · değişiklikler cihazda", icon: CloudOff, tone: "offline" }
    : syncing
      ? { text: "Eşitleniyor…", icon: RefreshCw, tone: "syncing" }
      : pendingCount
        ? { text: `${pendingCount} değişiklik bekliyor`, icon: Cloud, tone: "pending" }
        : { text: "Tüm değişiklikler eşitlendi", icon: Wifi, tone: "online" };
  const StatusIcon = status.icon;

  const listPanel = (
    <>
      <Button onClick={() => void createNote()} className="mb-4 h-11 w-full justify-start rounded-xl bg-[#1e2f50] text-white hover:bg-[#293e67]">
        <FilePlus2 className="size-4" /> Yeni not
      </Button>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#8c877d]" />
        <Input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Notlarda ara" placeholder="Notlarda ara" className="h-10 rounded-xl border-[#d8d2c7] bg-white pl-9" />
      </div>
      <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-[0.12em] text-[#7c776f]">Notlar</p>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
        {visibleNotes.map((note) => (
          <button
            key={note.id}
            onClick={() => setSelectedId(note.id)}
            className={`w-full rounded-xl p-3 text-left transition ${note.id === selected?.id ? "bg-white shadow-sm ring-1 ring-[#ded8cc]" : "hover:bg-white/70"}`}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="truncate font-semibold">{note.title || "Başlıksız not"}</span>
              {note.conflict ? <AlertTriangle className="size-4 shrink-0 text-[#b46c21]" /> : <span className="shrink-0 text-xs text-[#89847b]">{shortDate(note.updatedAt)}</span>}
            </div>
            <p className="mt-1 truncate text-sm text-[#77736c]">{note.content || "Henüz içerik yok"}</p>
          </button>
        ))}
        {!visibleNotes.length && <p className="px-3 py-8 text-center text-sm text-[#77736c]">Eşleşen not yok.</p>}
        {deletedNotes.length > 0 && (
          <div className="mt-5 border-t border-[#ded8cc] pt-4">
            <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-[0.12em] text-[#7c776f]">Son silinenler</p>
            {deletedNotes.map((note) => (
              <button key={note.id} onClick={() => setSelectedId(note.id)} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ${note.id === selected?.id ? "bg-white shadow-sm ring-1 ring-[#ded8cc]" : "text-[#6f6a62] hover:bg-white/70"}`}>
                <Trash2 className="size-3.5 shrink-0" /><span className="truncate">{note.title || "Başlıksız not"}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between rounded-xl border border-[#ded8cc] bg-white p-3 text-sm">
        <span className="flex min-w-0 items-center gap-2"><Cloud className="size-4 shrink-0 text-[#1e2f50]" /><span className="truncate">{user.displayName}</span></span>
        <span className="shrink-0 text-[#77736c]">{visibleNotes.length} not</span>
      </div>
    </>
  );

  return (
    <main className="min-h-screen bg-[#f4f1ea] text-[#20201e]">
      <header className="flex h-16 items-center justify-between border-b border-[#d9d4c8] bg-[#faf8f2]/95 px-3 sm:px-6">
        <div className="flex items-center gap-2 sm:gap-3">
          <Sheet>
            <SheetTrigger asChild><Button variant="ghost" size="icon" className="md:hidden"><Menu className="size-5" /><span className="sr-only">Not listesini aç</span></Button></SheetTrigger>
            <SheetContent side="left" className="w-[88%] bg-[#f7f4ed] p-4 sm:max-w-sm">
              <SheetHeader className="px-0 pb-4 text-left"><SheetTitle>Notlar</SheetTitle><SheetDescription>Bu cihazdaki notların</SheetDescription></SheetHeader>
              {listPanel}
            </SheetContent>
          </Sheet>
          <div className="grid size-9 place-items-center rounded-xl bg-[#1e2f50] text-sm font-bold text-white shadow-sm">S</div>
          <div className="hidden sm:block">
            <p className="text-base font-semibold leading-none">SyncNotes</p>
            <p className="mt-1 text-xs text-[#77736c]">{deviceLabel(deviceId)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setDemoOpen(true)} className="hidden border-[#d5cdbf] bg-white sm:flex">
            <Laptop2 className="size-4" /> İki cihaz demosu
          </Button>
          <button
            onClick={() => void syncNow(deviceId)}
            className={`status-pill status-${status.tone}`}
            title="Şimdi eşitle"
          >
            <StatusIcon className={`size-4 ${syncing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">{status.text}</span>
            <span className="sm:hidden">{online ? (syncing ? "Eşitleniyor" : pendingCount ? "Bekliyor" : "Eşitlendi") : "Çevrimdışı"}</span>
          </button>
        </div>
      </header>

      <section className="mx-auto grid h-[calc(100vh-4rem)] max-w-[1500px] grid-cols-1 bg-[#faf8f2] shadow-[0_0_50px_rgb(40_38_32/6%)] md:grid-cols-[310px_minmax(0,1fr)]">
        <aside className="hidden border-r border-[#d9d4c8] bg-[#f7f4ed] p-4 md:flex md:flex-col">{listPanel}</aside>
        <article className="flex min-w-0 flex-col bg-[#fffdf8]">
          {selected ? (
            selected.deletedAt ? (
              <div className="grid h-full place-items-center p-8 text-center">
                <div className="max-w-md">
                  <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#f0e5dd]"><Trash2 className="size-6 text-[#7a514d]" /></div>
                  <p className="mt-5 text-sm font-medium text-[#8a6256]">Silinen not · Sürüm {selected.version}</p>
                  <h1 className="mt-2 text-2xl font-semibold">{selected.title || "Başlıksız not"}</h1>
                  <p className="mt-3 line-clamp-4 whitespace-pre-wrap text-[#77736c]">{selected.content || "Bu not boştu."}</p>
                  <div className="mt-6 flex flex-wrap justify-center gap-2">
                    <Button onClick={() => void restoreDeleted()} className="bg-[#1e2f50]"><ArchiveRestore className="size-4" /> Notu geri yükle</Button>
                    <Button variant="outline" onClick={() => void loadHistory()}><History className="size-4" /> Sürüm geçmişi</Button>
                  </div>
                  <p className="mt-4 text-xs text-[#8b867d]">Silme kaydı tüm cihazlara tombstone olarak eşitlenir; eski bir cihaz bu notu yanlışlıkla geri getiremez.</p>
                </div>
              </div>
            ) : (
            <>
              <div className="flex items-center justify-between border-b border-[#e1dcd1] px-4 py-3 sm:px-8">
                <div className="flex min-w-0 items-center gap-2 truncate text-sm text-[#716d65]">
                  <span className={`size-2 shrink-0 rounded-full ${selected.conflict ? "bg-[#d18a2f]" : selected.dirty ? "bg-[#7d87a0]" : "bg-[#3f8d5b]"}`} />
                  <span className="truncate">{selected.conflict ? "Çakışma çözümü gerekiyor" : selected.dirty ? "Cihaza kaydedildi · eşitleme bekliyor" : `Sürüm ${selected.version} · ${deviceLabel(selected.updatedByDevice)}`}</span>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => void loadHistory()} className="text-[#514e48]"><History className="size-4" /><span className="hidden sm:inline">Geçmiş</span></Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button variant="ghost" size="icon" className="text-[#7a514d]"><Trash2 className="size-4" /><span className="sr-only">Notu sil</span></Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader><AlertDialogTitle>Bu not silinsin mi?</AlertDialogTitle><AlertDialogDescription>Silme işlemi diğer cihazlara da eşitlenir. Not, sürüm geçmişinden geri alınabilir.</AlertDialogDescription></AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel>Vazgeç</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void deleteSelected()}>Notu sil</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
              {selected.conflict && (
                <button onClick={() => setConflictOpen(true)} className="mx-4 mt-4 flex items-center justify-between rounded-xl border border-[#e5bd83] bg-[#fff5e4] px-4 py-3 text-left text-sm text-[#744818] sm:mx-8">
                  <span className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> Bu not iki cihazda değişti. Hiçbir içerik kaybolmadı.</span>
                  <span className="font-semibold">Çöz</span>
                </button>
              )}
              <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-5 py-7 sm:px-10 sm:py-11">
                <Input
                  value={selected.title}
                  onChange={(event) => scheduleSave({ ...selected, title: event.target.value })}
                  aria-label="Not başlığı"
                  className="h-auto rounded-none border-0 bg-transparent px-0 text-3xl font-bold tracking-[-0.03em] shadow-none focus-visible:ring-0 sm:text-4xl"
                />
                <p className="mt-2 text-sm text-[#89847b]">{new Date(selected.updatedAt).toLocaleString("tr-TR", { dateStyle: "long", timeStyle: "short" })}</p>
                <Textarea
                  value={selected.content}
                  onChange={(event) => scheduleSave({ ...selected, content: event.target.value })}
                  aria-label="Not içeriği"
                  placeholder="Yazmaya başla…"
                  className="mt-8 min-h-[360px] flex-1 resize-none rounded-none border-0 bg-transparent px-0 text-[1.05rem] leading-8 shadow-none focus-visible:ring-0"
                />
              </div>
              <footer className="flex items-center justify-between border-t border-[#e1dcd1] px-5 py-3 text-sm text-[#77736c] sm:px-8">
                <span>{selected.dirty ? "Yerel olarak kaydedildi" : "Sunucuyla eşit"}</span>
                <span>{selected.content.trim() ? selected.content.trim().split(/\s+/).length : 0} kelime</span>
              </footer>
            </>
            )
          ) : (
            <div className="grid h-full place-items-center p-8 text-center">
              <div><div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#e9e4d9]"><FilePlus2 className="size-6 text-[#1e2f50]" /></div><h1 className="mt-4 text-xl font-semibold">Yeni bir not oluştur</h1><p className="mt-1 text-[#77736c]">İlk harften itibaren cihazında güvende.</p><Button onClick={() => void createNote()} className="mt-5 bg-[#1e2f50]">Yeni not</Button></div>
            </div>
          )}
        </article>
      </section>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent className="bg-[#fffdf8] sm:max-w-md">
          <SheetHeader><SheetTitle>Sürüm geçmişi</SheetTitle><SheetDescription>Önceki bir sürümü geri yüklemek yeni bir sürüm oluşturur.</SheetDescription></SheetHeader>
          <div className="space-y-3 overflow-y-auto px-4 pb-6">
            {history.map((version) => (
              <div key={version.seq} className="rounded-xl border border-[#ddd6ca] bg-white p-4">
                <div className="flex items-center justify-between"><span className="font-semibold">Sürüm {version.version}</span><span className="text-xs text-[#7b766d]">{shortDate(version.updatedAt)}</span></div>
                <p className="mt-2 truncate text-sm font-medium">{version.title}</p>
                <p className="mt-1 line-clamp-2 text-sm text-[#77736c]">{version.content || "Boş not"}</p>
                <Button variant="outline" size="sm" onClick={() => void restoreVersion(version)} className="mt-3"><Undo2 className="size-4" /> Bu sürüme dön</Button>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={conflictOpen} onOpenChange={setConflictOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto bg-[#fffdf8] sm:max-w-5xl">
          <DialogHeader><DialogTitle>İki değişiklik çakıştı</DialogTitle><DialogDescription>İki kopya da aşağıda. Ortadaki birleşik metni düzenleyebilir, sonra tek bir sürüm olarak kaydedebilirsin.</DialogDescription></DialogHeader>
          {selected?.conflict && (
            <div className="grid gap-4 lg:grid-cols-3">
              <section className="rounded-xl border border-[#d8d2c7] bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wider text-[#766f65]">Bu cihazdaki</p><h3 className="mt-2 font-semibold">{selected.conflict.local.title}</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#5e5a54]">{selected.conflict.local.content}</p></section>
              <section className="rounded-xl border-2 border-[#8b99b6] bg-[#f8faff] p-4"><p className="text-xs font-semibold uppercase tracking-wider text-[#46597e]">Birleştirilmiş sonuç</p><Input value={mergeTitle} onChange={(event) => setMergeTitle(event.target.value)} className="mt-2 bg-white font-semibold" /><Textarea value={mergeContent} onChange={(event) => setMergeContent(event.target.value)} className="mt-3 min-h-52 bg-white leading-6" /></section>
              <section className="rounded-xl border border-[#d8d2c7] bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wider text-[#766f65]">Diğer cihazdaki</p><h3 className="mt-2 font-semibold">{selected.conflict.server.title}</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#5e5a54]">{selected.conflict.server.content}</p></section>
            </div>
          )}
          <DialogFooter className="sm:justify-between">
            <Button variant="ghost" onClick={() => void applyResolution(true)}>Sunucudaki sürümü kullan</Button>
            <Button onClick={() => void applyResolution(false)} className="bg-[#1e2f50]">Birleştir ve eşitle</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SyncDemo open={demoOpen} onOpenChange={setDemoOpen} ownerId={user.userId} />
      <Button onClick={() => setDemoOpen(true)} size="icon" className="fixed bottom-4 right-4 rounded-full bg-[#1e2f50] shadow-lg sm:hidden"><Laptop2 className="size-5" /><span className="sr-only">İki cihaz demosu</span></Button>
      <Toaster richColors position="bottom-right" />
    </main>
  );
}
