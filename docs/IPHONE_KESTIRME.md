# iPhone Kestirmeler (Shortcuts) Kurulum Rehberi

> **Kullanıcılar için kısa yol:** https://ronabai.github.io/newswallpaper-ai/kur/ → **iPhone'a Ekle** → **Kestirme Ekle** → bir kez çalıştırıp izin verin → tek otomasyon. Aşağıdaki elle kurulum yalnızca paylaşılan bağlantıyı kullanmak istemeyenler içindir. Yöneticinin paylaşılabilir kestirmeyi bir kez oluşturması: [KESTIRME_OLUSTURMA.md](KESTIRME_OLUSTURMA.md).

Bu rehber, NewsWallpaper AI sunucusundaki güncel görseli iPhone duvar kâğıdı olarak **Apple'ın desteklediği tek yöntemle**, yani Kestirmeler uygulamasındaki **"Set Wallpaper Photo / Duvar Kâğıdı Fotoğrafını Ayarla"** eylemiyle ayarlar.

## Önce bilmeniz gerekenler (iOS kısıtlamaları — gizlemiyoruz)

| Konu | Durum |
|---|---|
| Üçüncü taraf uygulamalar duvar kâğıdını değiştirebilir mi? | **Hayır.** iOS buna izin vermez. Tek resmî yol Kestirmeler'deki duvar kâğıdı eylemidir (iOS 16.4 ve sonrası). Özel/gizli API kullanılmaz. |
| Kestirmeyi sunucu otomatik kurabilir mi? | **Hayır.** iOS 15'ten beri `.shortcut` dosyaları Apple tarafından imzalanmalıdır (yalnızca macOS'taki `shortcuts sign` komutu veya iCloud paylaşım bağlantısıyla). Bu yüzden kestirmeyi bir kez **elle** oluşturuyorsunuz (~5 dk). Oluşturduktan sonra iCloud bağlantısıyla kendi diğer cihazlarınıza paylaşabilirsiniz. |
| Tamamen arka planda çalışır mı? | **Kısmen.** "Günün Saati" kişisel otomasyonunda **"Hemen Çalıştır"** seçilirse onay sormadan çalışır (iOS 17+). Ancak ilk çalıştırmada iOS ağ erişimi ve duvar kâğıdı için **izin sorar**; bunu bir kez elle onaylamanız gerekir. |
| Kilitli ekranda çalışır mı? | iOS sürümüne göre değişebilir. Bazı kullanıcılar iOS 18'de duvar kâğıdı eyleminin ara ara `com.apple.extensionKit.errorDomain error 2` hatası verdiğini bildiriyor (Apple topluluk forumları). Aşağıdaki **"Hata olursa tekrar dene"** adımı bunun için var. Kurulumdan sonra cihazınızda mutlaka test edin. |
| Odak (Focus) modları | Odak moduna bağlı duvar kâğıtları kullanıyorsanız, eylem o an aktif olan kilit ekranını değiştirir. |
| Sunucu erişimi | iPhone'un sunucuya internet üzerinden erişebilmesi gerekir (`PUBLIC_BASE_URL`). HTTPS önerilir (docker-compose içindeki Caddy profili otomatik sertifika alır). Evde çalıştırıyorsanız Cloudflare Tunnel / Tailscale gibi bir çözüm gerekir. |

## Ücretsiz (GitHub Pages) kurulumda adres

GitHub Pages kullanıyorsanız 1. adımdaki URL şudur: `https://KULLANICI.github.io/newswallpaper-ai/latest.json` (token yok). `download_url` alanı otomatik olarak `latest.jpg` adresini verir; aynı görsel tekrar indirilmez. 10. adımdaki `ack` bildirimi statik sitede yoktur, bu adımı atlayın. Kestirme yine cihazdaki `newswallpaper_last.txt` dosyasına kaydeder.

## Sunucu uç noktaları

| Uç nokta | Açıklama |
|---|---|
| `GET /api/wallpaper/latest` | Güncel duvar kâğıdının JSON bilgisi: `id`, `sha256`, `download_url`, `headline`, `summary`, `sources`, `updated_at` |
| `GET /api/wallpaper/latest.jpg` | Güncel görselin kendisi (ETag destekli) |
| `POST /api/wallpaper/ack` | Kestirme başarılı güncellemeyi bildirir: `{"image_id": "...", "device": "iPhone"}` → panelde "iPhone son alım" |

`SHORTCUT_TOKEN` ayarladıysanız tüm adreslerin sonuna `?token=GİZLİ_ANAHTAR` ekleyin (`download_url` bunu otomatik içerir).

## Kestirmeyi oluşturma (adım adım)

Kestirmeler uygulaması → sağ üstte **+** → adı: **NewsWallpaper**. Eylemleri sırayla ekleyin (eylem adları iOS sürümüne/diline göre küçük farklılık gösterebilir; parantez içinde İngilizce adlar var):

1. **URL** (URL)
   `https://SUNUCUNUZ/api/wallpaper/latest?token=GİZLİ_ANAHTAR`
2. **URL'nin İçeriğini Al** (Get Contents of URL) — Yöntem: GET.
3. **Sözlük Değerini Al** (Get Dictionary Value) — Anahtar: `id` → sonucu **Değişkeni Ayarla** (Set Variable) ile `YeniID` adlı değişkene atayın.
4. **Dosya Al** (Get File) — Konum: `Kestirmeler` klasörü (iCloud Drive/Shortcuts), Dosya yolu: `newswallpaper_last.txt`, **"Bulunamazsa Hata Göster" KAPALI**.
5. **Eğer** (If) — Girdi: *Dosya* (4. adım), Koşul: **içerir / is** → `YeniID`
   - **Eğer** bloğunun içine: **Bu Kestirmeyi Durdur** (Stop This Shortcut). → *Önceki görselle aynıysa indirme yapılmaz.*
   - **Değilse** (Otherwise) bloğuna aşağıdaki 6–10. adımları koyun.
6. **Sözlük Değerini Al** — Anahtar: `download_url`, Sözlük: 2. adımın sonucu.
7. **URL'nin İçeriğini Al** — 6. adımın sonucu (görsel indirilir).
8. **Duvar Kâğıdı Fotoğrafını Ayarla** (Set Wallpaper Photo)
   - Girdi: 7. adımdaki görsel
   - Hangi duvar kâğıdı: **Kilit Ekranı** (veya ikisi)
   - Eylemi genişletip **"Önizlemeyi Göster" (Show Preview) KAPALI**, **"Konuyu Kırp / Crop to Subject" KAPALI**.
   - *Hata olursa tekrar dene:* Bu eylemi hemen altına bir kez daha ekleyebilirsiniz (iOS 18'deki aralıklı hata için basit çözüm).
9. **Metin** (Text) → içerik: `YeniID` değişkeni → **Dosyayı Kaydet** (Save File): Kestirmeler klasörü, `newswallpaper_last.txt`, **"Üzerine Yaz" (Overwrite) AÇIK**, "Nereye Kaydedileceğini Sor" KAPALI. → *Başarılı güncelleme bilgisi cihazda saklanır.*
10. (İsteğe bağlı) **URL'nin İçeriğini Al** — `https://SUNUCUNUZ/api/wallpaper/ack?token=GİZLİ_ANAHTAR`, Yöntem: **POST**, İstek Gövdesi: **JSON** → `image_id` = `YeniID`, `device` = `iPhone`. → *Sunucu panelinde "iPhone son alım" görünür.*
11. (İsteğe bağlı) **Bildirim Göster** — "Duvar kâğıdı güncellendi".

**İlk çalıştırma:** Kestirmeyi bir kez elle çalıştırın ve iOS'un sorduğu **ağ erişimi** ve **duvar kâğıdı** izinlerine **"Her Zaman İzin Ver"** deyin. Bu adım atlanırsa otomasyon sessizce başarısız olabilir.

## Otomasyonu kurma (07.00 / 12.00 / 18.00)

Sunucu kontrolleri 07.00, 12.00 ve 18.00'de (Europe/Istanbul) yapar ve görsel üretimi birkaç dakika sürebilir. Bu yüzden iPhone tarafını **5–10 dakika sonrasına** kurun:

1. Kestirmeler → **Otomasyon** → **+** / Yeni Otomasyon → **Günün Saati** (Time of Day)
2. Saat: **07:10**, Tekrarla: **Günlük**
3. **Hemen Çalıştır** (Run Immediately) seçin, **"Çalıştırıldığında Bildir"** kapalı.
4. Sonraki ekranda **NewsWallpaper** kestirmesini seçin.
5. Aynısını **12:10** ve **18:10** için tekrarlayın.

> Not: Kestirme aynı görseli tekrar indirmediği için sık çalıştırmak maliyet oluşturmaz; isterseniz ek saatler de ekleyebilirsiniz.

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| "Geçersiz token" (401) | URL'deki `?token=` değeri `.env` içindeki `SHORTCUT_TOKEN` ile aynı olmalı. |
| "Henüz duvar kâğıdı yok" (404) | Panelden "Şimdi kontrol et" veya bir adayı "Seç ve üret" ile seçin. |
| Otomasyon çalıştı ama duvar kâğıdı değişmedi | Kestirmeyi elle çalıştırıp izinleri onaylayın; "Önizlemeyi Göster" kapalı mı kontrol edin. |
| `extensionKit error 2` | iOS 18'de bilinen aralıklı hata; duvar kâğıdı eylemini iki kez ekleyin veya iOS'u güncelleyin. |
| Metin kenarlarda kesiliyor | Görsel 9:16; iPhone ekranı ~19,5:9 olduğu için iOS yanları kırpar. Metin bu güvenli alana göre yerleştirildi. Tam oran için `.env`'de `OUTPUT_WIDTH=1290`, `OUTPUT_HEIGHT=2796` kullanın. |
