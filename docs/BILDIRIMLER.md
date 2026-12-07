# Son dakika bildirimleri (Web Push)

- **Ne zaman:** Duvar kâğıdı değiştiğinde ("Gündem değişti") ve son 6 saatte yapay zekânın 80+ puan verdiği uygun bir gelişme çıktığında ("Son dakika"). Her gelişme bir kez gönderilir; tek seferde en fazla 3 bildirim.
- **Kullanıcı:** Kurulum sayfası → Paylaş → Ana Ekrana Ekle → simgeden aç → **Bildirimlere izin ver** (iPhone'da iOS 16.4+, yalnızca ana ekrana eklenmiş web uygulamasında).
- **Servis:** `workers/push/worker.js` → Cloudflare Worker `newswallpaper-push` (`https://newswallpaper-push.ronabai.workers.dev`), 5 dakikada bir `notify.json`'u okur. Abonelikler ve VAPID anahtarı KV ad alanı `newswallpaper-push`'ta durur (depoda değil). Ücretsiz plan sınırları içinde.
- **Site tarafı:** `public/sw.js` (bildirimi gösterir), `public/manifest.webmanifest`, kurulum sayfasındaki 4. adım, `notify.json` (`scripts/build-static.js`). Servis adresi `PUSH_URL` ile değiştirilebilir; boşsa 4. adım görünmez.

## Servisi güncelleme
Token'da **Workers Scripts: Edit** ve **Workers KV Storage: Edit** yetkisi olmalı.
```bash
A=<CF_ACCOUNT_ID>; T=<CF_API_TOKEN>; NS=<KV namespace id>
printf '{"main_module":"worker.js","compatibility_date":"2026-12-01","bindings":[{"type":"kv_namespace","name":"KV","namespace_id":"%s"},{"type":"plain_text","name":"SITE","text":"https://ronabai.github.io/newswallpaper-ai"},{"type":"plain_text","name":"ORIGIN","text":"https://ronabai.github.io"}]}' "$NS" > meta.json
curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$A/workers/scripts/newswallpaper-push" -H "Authorization: Bearer $T" \
  -F "metadata=@meta.json;type=application/json" -F "worker.js=@workers/push/worker.js;filename=worker.js;type=application/javascript+module"
```
Zamanlayıcı (`*/5 * * * *`) ve workers.dev adresi bir kez açıldı; yeniden yüklemede korunur.

## Testler
`test/push.test.js`: şifrelemenin (RFC 8291) bağımsız bir çözücüyle açıldığı, VAPID imzasının doğrulandığı, geçersiz abonelik adreslerinin reddedildiği ve bildirim kararlarının (ilk çalışmada sessiz, her gelişme bir kez) doğru olduğu denenir.
