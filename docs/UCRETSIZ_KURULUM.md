# Ücretsiz Kurulum (0 $): GitHub Actions + GitHub Pages + Cloudflare Workers AI + telifsiz fotoğraflar

Bu kurulumda **sunucu yoktur** ve **hiçbir ücret ödenmez**:

| Parça | Ne yapar | Neden ücretsiz |
|---|---|---|
| GitHub Actions | Her saat haberleri toplar, analiz eder, duvar kâğıdını üretir | Herkese açık depolarda standart çalıştırıcılar ücretsiz |
| GitHub Pages | `latest.json`, `latest.jpg` ve salt okunur paneli yayınlar | Herkese açık depolarda ücretsiz |
| Cloudflare Workers AI *(isteğe bağlı)* | Haber analizi (Llama 3.3 70B), Türkçe/İngilizce olay birleştirme (bge-m3), savaş/afet için sembolik görsel (FLUX.1 schnell) | Günde 10.000 neuron ücretsiz; ücretsiz planda limit aşılırsa **fatura değil hata** oluşur. Sistem kendi sınırını 9.000'de tutar. |
| Wikimedia Commons / Wikidata, NASA, Openverse | Habere uygun, **lisansı kontrol edilmiş** gerçek fotoğraflar | Ücretsiz ve anahtarsız API'ler |

Cloudflare eklenmezse haber analizi ve Türkçe başlıklar **GitHub Models** ile yapılır: iş akışının kendi token'ı kullanılır (`permissions: models: read`), ek hesap veya anahtar gerekmez, ücretsiz kotayla sınırlıdır (varsayılan model `openai/gpt-4.1-mini`, adaylar 5'erli gruplar hâlinde). GitHub Models görsel üretmez; savaş/afet haberlerinde soyut tasarım kullanılır. GitHub Models da kullanılamazsa puanlama anahtar kelime sezgiseliyle yapılır.

> Tahmini kullanım (Cloudflare): kontrol başına analiz ~500–1.000 neuron, embedding < 50, FLUX görseli ~100. Saatlik kontrolde yeni olay gelmedikçe analiz yapılmaz; analiz kotanın en fazla 8.000'ini kullanır, kalanı görsel üretimine ayrılır. Bu tahmin; gerçek değer panelde **Maliyet** sekmesinde görünür.

## 1. Kodu GitHub'a koyun
1. github.com'da hesap açın → **New repository** → ad: `newswallpaper-ai` → **Public**.
2. Bu klasörde:
   ```bash
   git add -A
   git commit -m "NewsWallpaper AI"
   git branch -M main
   git remote add origin https://github.com/KULLANICI/newswallpaper-ai.git
   git push -u origin main
   ```

## 2. Actions'a yazma izni verin
**Settings → Actions → General → Workflow permissions → "Read and write permissions" → Save.**
(Gerekli: iş akışı durumu `state` dalına, siteyi `gh-pages` dalına yazar.)

## 3. (Önerilir) Cloudflare Workers AI anahtarı
1. dash.cloudflare.com'da ücretsiz hesap açın.
2. **AI → Workers AI → "Use REST API"** → **Create a Workers AI API Token** → token'ı kopyalayın.
3. Aynı sayfadaki **Account ID**'yi kopyalayın.
4. GitHub deposu → **Settings → Secrets and variables → Actions → New repository secret**:
   - `CF_ACCOUNT_ID` = hesap kimliği
   - `CF_API_TOKEN` = token
   Kredi kartı eklemeyin ve Workers Paid planına geçmeyin; böylece ücret oluşması mümkün değildir.

## 4. (İsteğe bağlı) Değişkenler
**Settings → Secrets and variables → Actions → Variables**:
| Ad | Varsayılan | Açıklama |
|---|---|---|
| `IMAGE_SOURCE` | `hybrid` | `hybrid` / `stock` (hiç AI görsel yok) / `ai` |
| `IMPORTANCE_THRESHOLD` | `70` | Bu puanın altındaki gelişmeler duvar kâğıdını değiştirmez |
| `HTTP_USER_AGENT` | depo adresiniz | Wikimedia için tanımlayıcı istemci adı |

## 5. İlk çalıştırma ve Pages
1. **Actions → NewsWallpaper → Run workflow** (action: `check`). 1–3 dakika sürer.
2. Bittiğinde **Settings → Pages → Build and deployment → Source: "Deploy from a branch" → Branch: `gh-pages` / `(root)` → Save.**
3. Birkaç dakika içinde site açılır: `https://KULLANICI.github.io/newswallpaper-ai/`
   - Panel: bu adresin kendisi (salt okunur)
   - Kestirme için: `https://KULLANICI.github.io/newswallpaper-ai/latest.json`

## 6. Yönetim (panelde düğmeler yerine)
Statik panel salt okunurdur; düğmeler sizi şu sayfaya götürür: **Actions → NewsWallpaper → Run workflow**

| İstek | action | target |
|---|---|---|
| Hemen kontrol et | `check` | – |
| Bir adayı seç ve görsel üret | `select` | Adaylar sekmesindeki olay numarası (ör. `42`) |
| Geçmişteki bir görseli geri getir | `activate` | Görsel kimliği (ör. `2026-12-06-42-a1b2c3`) |
| Otomatik seçimi kapat / aç | `auto_off` / `auto_on` | – |

## 7. iPhone
Paylaşılabilir kestirmeyi bir kez oluşturun: [KESTIRME_OLUSTURMA.md](KESTIRME_OLUSTURMA.md). iCloud bağlantısını `SHORTCUT_ICLOUD_URL` değişkenine yazdıktan sonra kullanıcılar yalnızca `https://KULLANICI.github.io/newswallpaper-ai/kur/` sayfasından **iPhone'a Ekle** der. GitHub Pages'te `SHORTCUT_TOKEN` desteklenmez, çünkü site herkese açıktır (içerik de zaten herkese açık haberler ve fotoğraflardır).

## Bilmeniz gerekenler (dürüst liste)
- **Zamanlama gecikmesi:** GitHub zamanlanmış görevleri yoğunlukta 10–30 dk gecikebilir. iPhone otomasyonunu 07:30 / 12:30 / 18:30'a kurun.
- **Önbellek:** GitHub Pages dosyaları ~10 dakika önbelleğe alabilir.
- **Hareketsiz depo:** GitHub, uzun süre etkinlik olmayan depolarda zamanlanmış görevleri durdurabilir (eski belgelerde 60 gün). Durursa GitHub e-posta gönderir; Actions sayfasından tek tıkla yeniden etkinleştirilir.
- **Depo herkese açık:** Kod, haber başlıkları ve görseller görünür. API anahtarları **Secrets** içinde gizli kalır.
- **Test durumu:** GitHub Actions + Pages gerçek depoda çalıştırıldı ve doğrulandı (her çalıştırmadan sonra site kendiliğinden güncelleniyor). **Cloudflare gerçek hesapla henüz denenmedi.** Site güncellenmezse Actions sekmesindeki "pages build and deployment" iş akışına bakın.

## Görsel kuralları (hybrid)
| Haber türü | Görsel |
|---|---|
| Uzay / bilim | NASA arşivi (NASA'nın kendi görselleri; üçüncü taraf/telifli işaretli olanlar atlanır) |
| Kişi, yer, kurum | Wikidata ana görseli → Wikimedia Commons, **lisansı kontrol edilerek** |
| Genel konular | Openverse'ten temsilî fotoğraf ("Temsilî görsel" etiketiyle) |
| **Savaş / afet** | **Gerçek fotoğraf asla kullanılmaz** (yanıltıcı veya ağır olabilir). AI sembolik görsel; Cloudflare yoksa soyut tasarım. |
| Ölüm (kişi) | Yalnızca AI bağlamı uygun bulursa (ör. bir kamu figürünün vefatı) arşiv portresi. **Failler, şüpheliler ve kurbanlar için portre kullanılmaz.** AI yoksa ölüm haberlerinde hiç portre kullanılmaz. |

**Lisans politikası:** Yalnızca Kamu malı, CC0, CC BY ve CC BY-SA kabul edilir. **NC** (ticari olmayan) ve **ND** (değiştirilemez; başlık eklemek değişikliktir) lisanslar, "fair use" ve özgür olmayan dosyalar reddedilir. Her duvar kâğıdının altına **"Arşiv fotoğrafı / Temsilî görsel · Lisans · Fotoğrafçı / Kaynak"** yazılır; panelde ve `latest.json` içinde lisans ve kaynak bağlantısı bulunur.
CC BY-SA fotoğraf kullanılan duvar kâğıtları da CC BY-SA kapsamındadır (yeniden paylaşılırsa aynı lisansla paylaşılmalıdır).

**Pexels kullanılmıyor:** API kuralları "Pexels içeriğini duvar kâğıdı uygulaması olarak sunmayı" açıkça yasaklıyor. **Unsplash kullanılmıyor:** API kuralları görsellerin kendi sunucularından gösterilmesini istiyor; bizim üzerine başlık eklenmiş kopya yayınlamamızla uyuşmuyor.
