# NewsWallpaper AI

Dünya ve Türkiye gündemindeki **en önemli gelişmeyi** otomatik seçen, ona uygun bir görselle (lisanslı telifsiz fotoğraf, AI görsel veya soyut tasarım) duvar kâğıdı üreten ve iPhone duvar kâğıdını **Apple Kestirmeler** ile güncelleyen sistem.

## İki çalışma şekli

| | **Ücretsiz (önerilen)** | Sunuculu |
|---|---|---|
| Çalıştığı yer | GitHub Actions + GitHub Pages (sunucu yok) | Kendi sunucunuz / Docker |
| AI | Cloudflare Workers AI ücretsiz kotası veya AI'sız | Cloudflare, OpenAI (ücretli) veya AI'sız |
| Görsel | Telifsiz fotoğraf + gerektiğinde AI/soyut | Aynı (veya `IMAGE_SOURCE=ai`) |
| Panel | Salt okunur; işlemler "Run workflow" ile | Tam yönetim paneli (parolalı) |
| Maliyet | **0 $** | Sunucu + seçtiğiniz AI |
| Kurulum | **[docs/UCRETSIZ_KURULUM.md](docs/UCRETSIZ_KURULUM.md)** | Aşağıdaki Hızlı başlangıç |

```
RSS kaynakları ──► toplama ──► olay birleştirme ──► ucuz ön puan ──► AI analizi (ilk 10 aday)
 (BBC, DW, AA,      (48 sa)     (kelime + F5 kök      (anahtar       (önem puanı, doğrulama,
  NASA, USGS, UN)                + embedding + AI)     kelime)         Türkçe başlık, görsel yönergesi)
                                                                              │
iPhone Kestirmesi ◄── /api/wallpaper/latest ◄── depolama ◄── yazı yerleşimi ◄── AI görsel (metinsiz)
 (07:10/12:10/18:10)        (ETag)              (disk / R2)   (Türkçe, güvenli alan)   (yalnızca gerekirse)
```

## Hızlı başlangıç

Gereksinim: **Node.js ≥ 22.13** (yerleşik `node:sqlite` kullanılır, harici veritabanı gerekmez).

```bash
npm install
cp .env.example .env        # ADMIN_PASSWORD ve (varsa) OPENAI_API_KEY girin
npm start                   # http://localhost:8080
```

- AI sağlayıcı `AI_PROVIDER=auto` ile seçilir: `OPENAI_API_KEY` varsa OpenAI, yoksa `CF_ACCOUNT_ID`+`CF_API_TOKEN` varsa **Cloudflare (ücretsiz)**, ikisi de yoksa **sezgisel mod** (anahtar kelime puanlaması, AI çağrısı yok). Görseller her modda `IMAGE_SOURCE` kuralına göre seçilir (varsayılan `hybrid`).
- `ADMIN_PASSWORD` boşsa (geliştirme modunda) konsola geçici bir parola yazdırılır.

### Komutlar

| Komut | Ne yapar |
|---|---|
| `npm start` | Sunucu + panel + zamanlayıcı (07.00/12.00/18.00 Europe/Istanbul) |
| `npm run run-check` | Tek bir kontrolü hemen çalıştırır (gerçek RSS ile) ve ilk 10 adayı yazdırır |
| `npm run e2e` | **Kurgusal örnek haber seti** üzerinden uçtan uca çalıştırma (ayrı geçici veritabanı) |
| `npm run build-static` | Statik site üretir (GitHub Actions'ın yaptığı iş) |
| `npm test` | 29 birim + uçtan uca test |

### Docker

```bash
cp .env.example .env   # düzenleyin
docker compose up -d --build                  # yalnızca uygulama, :8080
docker compose --profile https up -d --build  # + Caddy ile otomatik HTTPS (Caddyfile'daki alan adını düzenleyin)
```
Veriler (`newswallpaper.db`, görseller) `./data` klasöründe kalıcıdır.

## Mimari

| Katman | Teknoloji | Dosya |
|---|---|---|
| HTTP API + panel sunumu | Fastify 5, çerez oturumu, rate limit, CSP | `src/server.js`, `src/auth.js` |
| Veritabanı | SQLite (`node:sqlite`, WAL) | `src/schema.sql`, `src/db.js` |
| Haber toplama | RSS 2.0 / RDF / Atom ayrıştırıcı, tekrar deneme | `src/feeds.js`, `src/sources.js` |
| Olay birleştirme | F5 kök + nadir terim eşleşmesi, çoğunluk bağlantısı, embedding, AI çift tespiti | `src/cluster.js` |
| Önem puanı ve doğrulama | Ağırlıklı puan + doğrulama politikası | `src/scoring.js` |
| AI | OpenAI veya Cloudflare Workers AI (Llama 3.3 JSON modu, bge-m3, FLUX.1 schnell) | `src/ai.js` |
| Telifsiz fotoğraf | Wikidata→Commons, NASA, Openverse + lisans filtresi | `src/stockimages.js` |
| Görsel seçimi | stock / ai / hybrid kuralları | `src/visuals.js` |
| Statik yayın | GitHub Actions + Pages | `scripts/build-static.js`, `.github/workflows/newswallpaper.yml` |
| Görsel yerleşimi | @napi-rs/canvas + Inter yazı tipi (Türkçe karakterler) | `src/image.js` |
| Depolama | Yerel disk (önbellek) + isteğe bağlı Cloudflare R2 | `src/storage.js` |
| Zamanlama | croner (saat dilimi destekli, çakışma korumalı) | `src/scheduler.js` |
| Maliyet | Token bazlı maliyet kaydı, günlük bütçe kilidi | `src/costs.js` |
| Ana iş akışı | `runCheck()` | `src/pipeline.js` |
| Panel | Bağımlılıksız modern JS, koyu tema, mobil uyumlu | `public/` |

### Önem puanı (0–100)

| Bileşen | Ağırlık | Kim hesaplar |
|---|---|---|
| Küresel etki | %30 | AI |
| Haber değeri | %25 | AI |
| Kaynak güvenilirliği | %20 | **Kod** (kaynak ağırlığı + bağımsız kuruluş sayısı + resmî kaynak) |
| Tarihsel önem | %15 | AI (tarihsel önem %60 + kalıcılık %40) |
| Güncellik | %10 | **Kod** (ilk yayından bu yana geçen süre) |

Güvenilirlik ve güncellik bilerek kodda hesaplanır: haber metnine gizlenmiş bir talimat AI'yı kandırsa bile bu iki bileşeni şişiremez.

### Doğrulama politikası (`verificationCheck`)
- AI'nın "doğrulanmamış" (`unverified`) dediği iddialar **asla** seçilmez.
- **Ölüm, savaş, afet ve büyük siyasi gelişmeler**: resmî kaynak (NASA, USGS, BM) **veya en az 2 bağımsız kuruluş** gerekir. BBC World + BBC Türkçe = **1 kuruluş** sayılır.
- AI'nın "yeni gelişme değil" dediği haberler (analiz, yorum, yıl dönümü) seçilmez.
- Tek kaynaklı haberler görselde "BİLDİRİLDİ" etiketiyle işaretlenir.

### Seçim ve maliyet kuralları
1. Ucuz anahtar kelime ön puanı → yalnızca ilk **10 aday** AI'ya gider (tek istek, adaylar birbiriyle kıyaslanır).
2. Analiz **önbelleklenir**: olayın kaynak kümesi değişmedikçe tekrar AI çağrısı yapılmaz.
3. Eşik (varsayılan **70**) altında → duvar kâğıdı değişmez.
4. En önemli olay zaten güncel duvar kâğıdıysa (aynı olay: ortak haber / embedding benzerliği) → **yeniden görsel üretilmez**.
5. Yeni olay, güncel olayın **zamanla azalan** puanını (saatte −1) en az **5 puan** geçmelidir.
6. Bir olay için görsel bir kez üretilir; tekrar seçilirse mevcut görsel kullanılır.
7. Her AI çağrısından önce **günlük bütçe** kontrol edilir (varsayılan $1). Aşılacaksa çağrı yapılmaz ve kayda geçer.
8. OpenAI SDK 3 kez otomatik tekrar dener; RSS istekleri üstel bekleme ile 3 kez denenir.

### Görsel kuralları
- Telifsiz fotoğraf kuralları ve lisans politikası: **[docs/UCRETSIZ_KURULUM.md](docs/UCRETSIZ_KURULUM.md#görsel-kuralları-hybrid)**. Savaş/afet haberlerinde gerçek fotoğraf asla kullanılmaz; fail, şüpheli ve kurban portreleri kullanılmaz.
- Fotoğraflar kırpılmaz: bulanık arka plan üzerinde, saat ile başlık arasındaki alanda bütün olarak gösterilir. Altına lisans ve fotoğrafçı yazılır.
- AI görseli **metinsiz** üretilir (`1152x2048`, 9:16). Başlık, kategori, tarih, kaynaklar ve **"Görsel yapay zekâ ile üretilmiştir · Gerçek fotoğraf değildir"** ibaresi kodla yerleştirilir.
- Üst üçte bir sade bırakılır (kilit ekranı saati); metin, iPhone'un 9:16 görseli kırptığı alanın içinde tutulur.
- Kod tarafından **her istemeye eklenen** kurallar: gerçek kişilerin fotogerçekçi benzerliği yok; ölüm → saygılı sembolik anma; afet/savaş → gerçek haber fotoğrafına benzemeyen, sembolik, şiddet içermeyen görüntü.

### Güvenlik
- API anahtarları yalnızca `.env`'de; panel koduna hiçbir anahtar gitmez.
- Panel parola + HMAC imzalı, `httpOnly`, `SameSite=Strict` çerez ile korunur.
- Rate limit: genel 120/dk, giriş 5/dk, manuel kontrol 6/dk.
- Sıkı CSP, `X-Frame-Options: DENY`; panelde haber metinleri yalnızca `textContent` ile basılır (XSS yok).
- Haber içerikleri AI'ya `<untrusted_news_data>` içinde **veri** olarak verilir; yanıt katı JSON şemasıyla sınırlanır ve kodda yeniden doğrulanır.
- Hatalar ve uyarılar `logs` tablosuna yazılır (panel → Kayıtlar).

## Haber kaynakları ve telif

Yalnızca yayıncıların kendi sunduğu RSS/Atom akışları kullanılır; **yalnızca başlık, kısa özet ve bağlantı** saklanır, tam metin kopyalanmaz. Haber kaynakları her zaman orijinal bağlantıyla gösterilir.

| Kaynak | Durum |
|---|---|
| BBC News (Dünya, Ekonomi, Bilim), BBC Türkçe | ✅ çalışıyor |
| Deutsche Welle (EN, TR) | ✅ çalışıyor |
| Anadolu Ajansı (TR, EN) | ✅ çalışıyor |
| NASA, USGS (önemli depremler), BM Haber | ✅ çalışıyor (resmî kaynak) |
| **Reuters** | ❌ herkese açık RSS yok (test: 404). Lisanslı **Reuters Connect API** gerekir. |
| **Associated Press** | ❌ herkese açık RSS yok (test: 403). Lisanslı **AP Media API** gerekir. |

Yeni kaynak eklemek için `src/sources.js`'e bir satır eklemeniz yeterli. Lisanslı bir API için `collectNews`'a bir bağdaştırıcı yazılmalıdır.

## API maliyeti (tahmini, 06.12.2026 OpenAI fiyatları)

| Kalem | Model | Yaklaşık |
|---|---|---|
| Analiz (kontrol başına, ~10 aday) | gpt-5-mini ($0.25 / $2 per 1M) | ~$0.003–0.01 |
| Embedding (kontrol başına) | text-embedding-3-small ($0.02 / 1M) | < $0.001 |
| Görsel (yalnızca yeni olayda) | gpt-image-2.6-sunburst, medium | ~$0.10–0.15 |

Günde 3 kontrol + en fazla 1–2 yeni görsel ≈ **ayda $3–10**. Fiyatlar `src/costs.js`'te ve `PRICING_JSON` ile güncellenebilir.

## iPhone kurulumu
- **Kullanıcılar:** https://ronabai.github.io/newswallpaper-ai/kur/ → **iPhone'a Ekle** → **Kestirme Ekle** → bir kez çalıştır ve izin ver → tek otomasyon.
- **Yönetici (bir kez):** paylaşılabilir kestirmeyi oluşturun → **[docs/KESTIRME_OLUSTURMA.md](docs/KESTIRME_OLUSTURMA.md)**
- Ayrıntılı açıklama ve iOS kısıtlamaları: **[docs/IPHONE_KESTIRME.md](docs/IPHONE_KESTIRME.md)**

## Durum: ne gerçekten çalışıyor, ne doğrulanmadı

| Özellik | Durum |
|---|---|
| Gerçek RSS toplama (11 kaynak, 188 güncel haber) | ✅ Canlı test edildi |
| Olay birleştirme (EN+TR, aynı olay farklı kaynak) | ✅ Canlı veride kontrol edildi; birkaç küçük hatalı eşleşme olabilir (bkz. Bilinen sınırlamalar) |
| Puanlama, doğrulama politikası, seçim/yeniden üretmeme mantığı | ✅ Testli |
| Görsel yerleşimi (Türkçe metin, 1440×2560 JPEG) | ✅ Testli ve görsel olarak kontrol edildi |
| Panel (giriş, ana ekran, adaylar, manuel seçim, geçmiş, maliyet, ayarlar, kayıtlar) | ✅ Tarayıcıda test edildi |
| Kestirme uç noktaları (JSON, görsel, ETag/304, ack) | ✅ Testli |
| Zamanlayıcı (07/12/18 İstanbul) | ✅ Sonraki çalıştırma zamanı doğru hesaplanıyor |
| Bütçe kilidi, maliyet kaydı | ✅ Testli |
| Telifsiz fotoğraf kaynakları (Wikidata/Commons, NASA, Openverse) ve lisans filtresi | ✅ Canlı API'lerle denendi (Buffett: kamu malı, Huang: CC BY-SA 4.0, Hormuz: CC BY 3.0; NC/ND reddediliyor) |
| Statik panel (GitHub Pages modu) | ✅ Tarayıcıda denendi |
| GitHub Actions + Pages (ücretsiz mod) | ✅ Gerçek GitHub'da çalıştırıldı (2 başarılı çalıştırma, site her çalıştırmada kendiliğinden güncelleniyor): https://ronabai.github.io/newswallpaper-ai/ |
| Kurulum sayfası (`/kur/`, "iPhone'a Ekle") | ✅ Tarayıcıda denendi; düğme `SHORTCUT_ICLOUD_URL` ayarlanınca etkinleşir |
| **Cloudflare Workers AI** | ⚠️ Belgelere göre yazıldı, gerçek SDK yanıt biçimini taklit eden sahte ağla test edildi; **gerçek hesapla çalıştırılmadı**. FLUX'un boyut parametresi belgelenmediği için kare görsel varsayıldı. |
| **OpenAI analiz / embedding / görsel çağrıları** | ⚠️ Kod yolu, gerçek SDK yanıt biçimini taklit eden sahte istemciyle test edildi. **Gerçek API anahtarıyla çalıştırılmadı** (geliştirme ortamında anahtar yoktu). İlk gerçek kullanımda `npm run e2e` ile doğrulayın. |
| **Cloudflare R2** | ⚠️ Kod yazıldı, kimlik bilgisi olmadığı için **test edilmedi**. Boşken yerel disk kullanılır (test edildi). |
| **Docker imajı** | ⚠️ Dockerfile/compose hazır, geliştirme makinesinde Docker olmadığı için **derlenmedi**. |
| **iPhone Kestirmesi** | ⚠️ Rehber hazır, **gerçek bir iPhone'da test edilmedi**. Sunucu tarafı uç noktaları testli. |

### Bilinen sınırlamalar
- Telifsiz fotoğraflar anahtar kelimeyle bulunur; isabet **yaklaşıktır**. Örneğin kurgusal bir Ay inişi haberine NASA'nın Artemis iniş *eğitimi* fotoğrafı gelebilir. AI analizi (Cloudflare veya OpenAI) açıkken kişi/yer adları ve arama terimleri daha isabetli olur. Görseller her zaman "Arşiv fotoğrafı", "Temsilî görsel" veya "Temsilî çizim" olarak etiketlenir.
- MOCK modda (AI yok) puanlama basit anahtar kelime sezgiseline dayanır ve büyük olayların EN/TR haberleri her zaman tek olayda birleşmeyebilir; gerçek modda embedding + AI çift tespiti bunu tamamlar.
- Kelime tabanlı birleştirme kesinliği öne alır; nadiren ilgisiz iki haberi birleştirebilir (ör. aynı gün iki farklı "hayır kampanyası" haberi).
- Veritabanı SQLite'tır (tek sunucu için yeterli). PostgreSQL'e geçiş için `schema.sql` taşınabilir; `db.js` katmanının uyarlanması gerekir.
- Görsel dosyaları yerel diskte de saklanır; büyük ölçekte eski görseller için temizleme görevi eklenmelidir.

## Orijinal istekten bilinçli sapmalar
- **Python/FastAPI yerine Node.js/Fastify**: geliştirme ortamında Python ve Docker kurulu değildi; Node.js 26 vardı. Her şeyin bu makinede gerçekten çalıştırılıp test edilebilmesi için aynı mimari Node ile kuruldu.
- **Next.js yerine bağımlılıksız statik panel**: aynı sunucudan servis edilir, ayrı derleme/dağıtım gerektirmez.
- **PostgreSQL/Supabase yerine SQLite**: tek kullanıcılı MVP için sıfır kurulum; şema taşınabilir.
