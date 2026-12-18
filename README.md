# SyncNotes

> **In English:** An offline-first notes app. Writes go to IndexedDB first, then sync through a durable queue with idempotent operations, optimistic version checks, explicit conflict resolution, tombstone deletes and version history.

İnternet bağlantısı olmasa da çalışan, bağlantı geri geldiğinde değişiklikleri güvenilir biçimde eşitleyen düz metin not uygulaması. Proje yalnızca arayüzü değil; yerel veri tabanı, bekleyen işlem kuyruğu, iyimser sürüm kontrolü, idempotent yeniden deneme, tombstone silme, açık çakışma çözümü ve sürüm geçmişini birlikte ele alır.

## Öne çıkanlar

- **Offline-first yazma:** Her değişiklik önce IndexedDB'ye kaydedilir. Kullanıcı ağ cevabını beklemez.
- **Kalıcı işlem kuyruğu:** Her işlem benzersiz bir kimlik taşır. Başarısız istekler üstel gecikmeyle yeniden denenir.
- **İdempotent sunucu:** Aynı işlem yeniden gelirse ikinci kez uygulanmaz; önceki sonuç döndürülür.
- **İyimser sürüm kontrolü:** Düzenleme başladığı sunucu sürümünü bildirir. Sürüm değişmişse iki kopya da korunur ve kullanıcıya açık bir birleştirme ekranı gösterilir.
- **Tombstone silme:** Silinen not sunucudan fiziksel olarak kaldırılmaz. Eski bir cihazdaki kopya notu yanlışlıkla diriltemez; geri getirme açık bir restore işlemidir.
- **Sürüm geçmişi:** Her başarılı yazma ayrı bir sürüm kaydı oluşturur. Eski sürüme dönmek geçmişi değiştirmek yerine yeni bir sürüm ekler.
- **Kullanıcı izolasyonu:** Bütün not, sürüm ve işlem sorguları kimliği doğrulanmış owner_id ile kapsamlanır. İstemciden kullanıcı kimliği kabul edilmez.
- **PWA:** Uygulama kabuğu önbelleğe alınır; daha önce yetkilendirilmiş cihaz çevrimdışı açılabilir.
- **İki cihaz demosu:** Aynı tarayıcı içinde telefon ve bilgisayar simülasyonu gerçek eşitleme API'sini kullanır.

## Demo akışı

1. Sağ üstten **İki cihaz demosu**nu aç.
2. Telefonu ve bilgisayarı çevrimdışı yap.
3. Aynı notu iki tarafta farklı düzenle.
4. Önce telefonu, sonra bilgisayarı yeniden bağla.
5. Bilgisayarda oluşan çakışma ekranında iki kopyayı karşılaştır.
6. Birleştirilmiş metni kaydet; iki cihazın aynı sürüme geldiğini gör.

## Mimari

~~~mermaid
flowchart LR
  UI[React not editörü] --> IDB[(IndexedDB)]
  UI --> Q[Kalıcı işlem kuyruğu]
  Q -->|operation_id + base_version| API[Sync API]
  API --> OPS[(İşlem günlüğü)]
  API --> NOTES[(D1 notlar + tombstone)]
  API --> VERSIONS[(D1 sürüm geçmişi)]
  API -->|applied / conflict| IDB
~~~

### Yazma protokolü

Her istemci işlemi şu alanları gönderir:

- operationId: yeniden denemelerde değişmeyen idempotency anahtarı
- noteId: cihazlar arasında sabit not kimliği
- action: create, update, delete veya restore
- baseVersion: kullanıcının düzenlemeye başladığı sunucu sürümü
- payload: başlık ve düz metin içerik

Sunucu önce operationId kaydını kontrol eder. İşlem daha önce tamamlandıysa kayıtlı sonucu döndürür. Yeni işlemde baseVersion güncel sürümle eşleşirse yeni sürüm atomik D1 batch'iyle yazılır. Eşleşmezse sunucu kopyası conflict sonucu olarak döner; yerel kopya IndexedDB'de korunur.

### Silme güvenliği

Silme işlemi deleted_at alanını dolduran yeni bir sürümdür. Not satırı ve geçmişi tutulur. Sıradan update, tombstone durumundaki notu geri getiremez; yalnızca açık restore işlemi bunu yapabilir.

### Veri izolasyonu

Site oturumu platformun doğrulanmış kullanıcı başlıklarından okunur. API, istemciden ownerId almaz. Tüm anahtarlar ve sorgular sunucunun belirlediği owner_id ile birleştirilir. İstemci verisi de kullanıcı ve cihaz kimliğiyle isimlendirilir.

## Yerel geliştirme

Gereksinim: Node.js 22.13 veya üzeri.

~~~bash
npm install
npm run build
npx wrangler d1 execute DB --config dist/server/wrangler.json --local --persist-to .wrangler/state --file drizzle/0000_handy_frightful_four.sql
npm run dev
~~~

Yerel adres: http://localhost:5173. İlk girişte geliştirme oturumu için “ChatGPT ile giriş yap” bağlantısını kullan. Yerel kimlik yalnızca geliştirme sunucusunda kullanılır. Üretim kimlik doğrulaması Sites platformuna bağlıdır; farklı bir sunucuya taşırken güvenilir bir oturum sağlayıcısı bağlanmalıdır. Geliştirme modunda service worker devre dışıdır; çevrimdışı açılış üretim sürümünde kullanılabilir.

Üretim derlemesi ve testler:

~~~bash
npm test
npx tsc --noEmit
npm run build
~~~

Geliştirme sunucusu açıkken `node tests/api.integration.mjs` çalıştırılabilir. Bu test kimliksiz/sahte başlıklı isteği, yinelenen işlem teslimini, eski sürüm çakışmasını, tombstone korumasını, geri getirmeyi ve geçmişi denetler. Kendi benzersiz test notunu üretir ve sonunda çöp kutusuna taşır.

## Proje yapısı

- components/syncnotes-app.tsx — ana not deneyimi, geçmiş ve çakışma çözümü
- components/sync-demo.tsx — iki cihaz mülakat demosu
- lib/client-db.ts — IndexedDB veri ve işlem kuyruğu
- lib/sync-engine.ts — eşitleme, yeniden deneme ve yerel/sunucu birleştirme
- app/api/sync/route.ts — idempotent D1 senkronizasyon uç noktası
- app/api/history/route.ts — kullanıcıya özel sürüm geçmişi
- db/schema.ts — not, sürüm ve işlem günlüğü şeması
- tests/sync-rules.test.ts — çakışma ve tombstone kuralları

## Kapsam

İlk sürüm düz metin notlara ve kullanıcı kontrollü çakışma çözümüne odaklanır. Eş zamanlı karakter bazlı ortak düzenleme (CRDT/OT), ekler ve paylaşım bilinçli olarak sonraki sürüme bırakılmıştır.
