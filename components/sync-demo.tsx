"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Laptop2, Loader2, RotateCcw, Smartphone, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { getLocalNote, noteKey } from "@/lib/client-db";
import { newId, resolveConflict, saveLocalChange, synchronize } from "@/lib/sync-engine";
import type { LocalNote } from "@/lib/sync-types";

type Device = "phone" | "laptop";

function demoNote(ownerId: string, deviceId: string, id: string): LocalNote {
  const now = new Date().toISOString();
  return {
    key: noteKey(ownerId, deviceId, id),
    ownerId,
    deviceId,
    id,
    title: "Lansman kontrol listesi",
    content: "Sunum akışını son kez kontrol et.\nDemo hesabını hazırla.",
    version: 0,
    deletedAt: null,
    updatedAt: now,
    updatedByDevice: deviceId,
    dirty: true,
    conflict: null,
  };
}

export function SyncDemo({
  open,
  onOpenChange,
  ownerId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ownerId: string;
}) {
  const [noteId, setNoteId] = useState("");
  const [phone, setPhone] = useState<LocalNote | null>(null);
  const [laptop, setLaptop] = useState<LocalNote | null>(null);
  const [phoneOnline, setPhoneOnline] = useState(true);
  const [laptopOnline, setLaptopOnline] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [phoneSyncing, setPhoneSyncing] = useState(false);
  const [laptopSyncing, setLaptopSyncing] = useState(false);
  const [mergeContent, setMergeContent] = useState("");
  const timers = useRef<Record<Device, ReturnType<typeof setTimeout> | null>>({ phone: null, laptop: null });

  const load = useCallback(
    async (id = noteId) => {
      if (!id) return;
      const [phoneNote, laptopNote] = await Promise.all([
        getLocalNote(ownerId, "demo-phone", id),
        getLocalNote(ownerId, "demo-laptop", id),
      ]);
      setPhone(phoneNote ?? null);
      setLaptop(laptopNote ?? null);
      if (laptopNote?.conflict) {
        setMergeContent(`${laptopNote.conflict.local.content}\n\n--- Diğer cihazdaki ek ---\n${laptopNote.conflict.server.content}`);
      }
    },
    [noteId, ownerId],
  );

  const syncDevice = useCallback(
    async (device: Device, id = noteId) => {
      if (!id || !navigator.onLine) return;
      const setSyncing = device === "phone" ? setPhoneSyncing : setLaptopSyncing;
      setSyncing(true);
      try {
        await synchronize(ownerId, `demo-${device}`);
        await load(id);
      } finally {
        setSyncing(false);
      }
    },
    [load, noteId, ownerId],
  );

  const prepare = useCallback(async () => {
    if (!navigator.onLine) return;
    setPreparing(true);
    const id = newId("demo-note");
    setNoteId(id);
    setPhoneOnline(true);
    setLaptopOnline(true);
    const initial = demoNote(ownerId, "demo-phone", id);
    await saveLocalChange({ ownerId, deviceId: "demo-phone", note: initial, action: "create" });
    await synchronize(ownerId, "demo-phone");
    await synchronize(ownerId, "demo-laptop");
    const [phoneNote, laptopNote] = await Promise.all([
      getLocalNote(ownerId, "demo-phone", id),
      getLocalNote(ownerId, "demo-laptop", id),
    ]);
    setPhone(phoneNote ?? null);
    setLaptop(laptopNote ?? null);
    setPreparing(false);
  }, [ownerId]);

  useEffect(() => {
    if (open && !noteId) void prepare();
  }, [noteId, open, prepare]);

  function edit(device: Device, field: "title" | "content", value: string) {
    const current = device === "phone" ? phone : laptop;
    const setter = device === "phone" ? setPhone : setLaptop;
    if (!current) return;
    const next = { ...current, [field]: value, dirty: true };
    setter(next);
    const oldTimer = timers.current[device];
    if (oldTimer) clearTimeout(oldTimer);
    timers.current[device] = setTimeout(() => {
      void (async () => {
        await saveLocalChange({
          ownerId,
          deviceId: `demo-${device}`,
          note: next,
          action: next.version === 0 ? "create" : "update",
        });
        const connected = device === "phone" ? phoneOnline : laptopOnline;
        if (connected) await syncDevice(device);
        else await load();
      })();
    }, 350);
  }

  async function setConnected(device: Device, connected: boolean) {
    if (device === "phone") setPhoneOnline(connected);
    else setLaptopOnline(connected);
    if (connected) {
      await new Promise((resolve) => setTimeout(resolve, 450));
      await syncDevice(device);
    }
  }

  async function mergeConflict() {
    if (!laptop?.conflict) return;
    await resolveConflict({
      ownerId,
      deviceId: "demo-laptop",
      note: laptop,
      title: laptop.title,
      content: mergeContent,
    });
    await syncDevice("laptop");
    await syncDevice("phone");
  }

  const conflict = laptop?.conflict ?? phone?.conflict;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94vh] overflow-y-auto bg-[#f4f1ea] p-0 sm:max-w-6xl">
        <DialogHeader className="border-b border-[#d8d2c7] bg-[#fffdf8] px-6 py-5">
          <DialogTitle className="flex items-center gap-2 text-xl"><Laptop2 className="size-5 text-[#1e2f50]" /> İki cihaz eşitleme demosu</DialogTitle>
          <DialogDescription>İki cihazı çevrimdışı yap, aynı notu farklı düzenle, sonra önce telefonu ve ardından bilgisayarı yeniden bağla.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 px-5 sm:grid-cols-3">
          <div className="rounded-xl border border-[#d8d2c7] bg-white p-3 text-sm"><span className="mr-2 inline-grid size-6 place-items-center rounded-full bg-[#1e2f50] text-xs font-bold text-white">1</span> İki anahtarı kapat</div>
          <div className="rounded-xl border border-[#d8d2c7] bg-white p-3 text-sm"><span className="mr-2 inline-grid size-6 place-items-center rounded-full bg-[#1e2f50] text-xs font-bold text-white">2</span> Metinleri farklı değiştir</div>
          <div className="rounded-xl border border-[#d8d2c7] bg-white p-3 text-sm"><span className="mr-2 inline-grid size-6 place-items-center rounded-full bg-[#1e2f50] text-xs font-bold text-white">3</span> Telefonu, sonra bilgisayarı aç</div>
        </div>

        {preparing ? (
          <div className="grid min-h-80 place-items-center"><div className="text-center"><Loader2 className="mx-auto size-7 animate-spin text-[#1e2f50]" /><p className="mt-3 text-sm text-[#77736c]">İki cihaz aynı notla hazırlanıyor…</p></div></div>
        ) : (
          <div className="grid gap-5 px-5 pb-5 lg:grid-cols-2">
            <DeviceCard
              icon={<Smartphone className="size-5" />}
              name="Telefon"
              note={phone}
              online={phoneOnline}
              syncing={phoneSyncing}
              onOnlineChange={(value) => void setConnected("phone", value)}
              onTitleChange={(value) => edit("phone", "title", value)}
              onContentChange={(value) => edit("phone", "content", value)}
            />
            <DeviceCard
              icon={<Laptop2 className="size-5" />}
              name="Bilgisayar"
              note={laptop}
              online={laptopOnline}
              syncing={laptopSyncing}
              onOnlineChange={(value) => void setConnected("laptop", value)}
              onTitleChange={(value) => edit("laptop", "title", value)}
              onContentChange={(value) => edit("laptop", "content", value)}
            />
          </div>
        )}

        {conflict && (
          <section className="mx-5 mb-5 rounded-2xl border-2 border-[#d6923b] bg-[#fff8ec] p-5">
            <div className="flex items-start gap-3"><div className="grid size-9 shrink-0 place-items-center rounded-full bg-[#f4dfbd]"><AlertTriangle className="size-5 text-[#995b17]" /></div><div><h3 className="font-semibold text-[#693e13]">Çakışma bulundu — iki sürüm de korundu</h3><p className="mt-1 text-sm text-[#7d5b34]">Birleştirilmiş sonucu düzenle. Kaydettiğinde yeni bir sürüm oluşur ve iki cihaz eşitlenir.</p></div></div>
            <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.25fr_1fr]">
              <ReadOnlyVersion label="Bilgisayardaki" content={conflict.local.content} />
              <div className="rounded-xl border-2 border-[#8796b5] bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wider text-[#46597e]">Birleştirilmiş sonuç</p><Textarea value={mergeContent} onChange={(event) => setMergeContent(event.target.value)} className="mt-3 min-h-40 leading-6" /><Button onClick={() => void mergeConflict()} className="mt-3 w-full bg-[#1e2f50]"><Check className="size-4" /> Birleştir ve iki cihaza eşitle</Button></div>
              <ReadOnlyVersion label="Telefondaki" content={conflict.server.content} />
            </div>
          </section>
        )}

        <div className="flex items-center justify-between border-t border-[#d8d2c7] bg-[#fffdf8] px-5 py-4">
          <p className="text-sm text-[#77736c]">{conflict ? "Müdahale gerekli" : phone?.version === laptop?.version && phone?.version ? `İki cihaz da sürüm ${phone.version} üzerinde` : "Değişiklikler cihazlarda güvende"}</p>
          <Button variant="outline" onClick={() => void prepare()} disabled={preparing || !navigator.onLine}><RotateCcw className="size-4" /> Demoyu sıfırla</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DeviceCard({
  icon,
  name,
  note,
  online,
  syncing,
  onOnlineChange,
  onTitleChange,
  onContentChange,
}: {
  icon: React.ReactNode;
  name: string;
  note: LocalNote | null;
  online: boolean;
  syncing: boolean;
  onOnlineChange: (value: boolean) => void;
  onTitleChange: (value: string) => void;
  onContentChange: (value: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#d8d2c7] bg-[#fffdf8] shadow-sm">
      <header className="flex items-center justify-between border-b border-[#ded8cc] px-4 py-3">
        <div className="flex items-center gap-2 font-semibold text-[#2c2a26]">{icon}{name}</div>
        <label className="flex items-center gap-2 text-sm">
          {online ? <Wifi className="size-4 text-[#34734a]" /> : <WifiOff className="size-4 text-[#a05a34]" />}
          <span>{online ? (syncing ? "Eşitleniyor" : "Çevrimiçi") : "Çevrimdışı"}</span>
          <Switch checked={online} onCheckedChange={onOnlineChange} aria-label={`${name} bağlantısı`} />
        </label>
      </header>
      <div className="p-5">
        <Input value={note?.title ?? ""} onChange={(event) => onTitleChange(event.target.value)} disabled={!note} className="border-0 bg-transparent px-0 text-xl font-bold shadow-none focus-visible:ring-0" />
        <Textarea value={note?.content ?? ""} onChange={(event) => onContentChange(event.target.value)} disabled={!note} className="mt-3 min-h-52 resize-none border-[#e1dcd1] bg-white leading-7" />
        <div className="mt-3 flex items-center justify-between text-xs text-[#77736c]"><span>{note?.dirty ? "Yerel değişiklik bekliyor" : online ? "Eşitlendi" : "Yerel kopya"}</span><span>Sürüm {note?.version ?? 0}</span></div>
      </div>
    </section>
  );
}

function ReadOnlyVersion({ label, content }: { label: string; content: string }) {
  return <div className="rounded-xl border border-[#ded8cc] bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wider text-[#766f65]">{label}</p><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[#5e5a54]">{content}</p></div>;
}
