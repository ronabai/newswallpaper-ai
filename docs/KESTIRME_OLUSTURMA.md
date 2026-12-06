# Paylaşılabilir Kestirmeyi Oluşturma (yalnızca bir kez, yönetici için)

Bu kestirmeyi **bir kez** kendi iPhone'unuzda oluşturup iCloud bağlantısıyla paylaşırsınız. Diğer kullanıcılar bunu yapmaz: kurulum sayfasındaki **iPhone'a Ekle** düğmesine dokunup **Kestirme Ekle** derler.

- Kurulum sayfası: `https://ronabai.github.io/newswallpaper-ai/kur/`
- Kestirmenin indirdiği görsel: `https://ronabai.github.io/newswallpaper-ai/latest.jpg`

> Eylem adları iOS sürümüne ve diline göre küçük farklılıklar gösterebilir; parantez içinde İngilizce adları var. Eylemleri **Eylem Ara** kutusuna adlarını yazarak bulursunuz. Değişkenleri seçmek için alana dokunup **Değişken Seç**'i kullanın.

## Kestirme: "Haber Duvar Kâğıdı" (2 eylem, ~1 dakika)

Kestirmeler → **+** → üstteki adı **Haber Duvar Kâğıdı** yapın.

| # | Eylem | Ayarlar |
|---|---|---|
| 1 | **URL'nin İçeriğini Al** (Get Contents of URL) | URL: `https://ronabai.github.io/newswallpaper-ai/latest.jpg` |
| 2 | **Duvar Kâğıdı Fotoğrafını Ayarla** (Set Wallpaper Photo) | **Kilit Ekranı** · eylemi genişletin: **Önizlemeyi Göster: KAPALI**, **Konuyu Kırp: KAPALI** |

`latest.jpg` her zaman güncel görseldir; ayrıca JSON okumaya gerek yoktur. Görsel değişmediyse kestirme aynı fotoğrafı yeniden ayarlar, bunun bir zararı yoktur.

Kurulum sayfası, iCloud bağlantısı henüz ayarlanmamışken bu iki adımı "Adresi Kopyala" ve "Kestirmeler'i Aç" düğmeleriyle kullanıcıya kendisi gösterir.

### Kendi telefonunuzda test
1. Kestirmeye dokunup çalıştırın. **İnternet** ve **duvar kâğıdı** izinlerine **"Her Zaman İzin Ver"** deyin.
2. Kilit ekranı değişmeli.
3. **iOS 18 notu:** 2. adım ara ara `extensionKit error 2` hatası verirse, 2. adımı alt alta bir kez daha ekleyin.

## Paylaşma ve kurulum sayfasına bağlama
1. Kestirmeler'de **Haber Duvar Kâğıdı**'na uzun basın → **Paylaş** → **iCloud Bağlantısını Kopyala** (Copy iCloud Link).
   Bağlantı `https://www.icloud.com/shortcuts/…` biçimindedir. Paylaşılan kestirmede kişisel bilgi yoktur; yalnızca yukarıdaki adımlar vardır.
2. GitHub → depo → **Settings → Secrets and variables → Actions → Variables → New repository variable**:
   - Ad: `SHORTCUT_ICLOUD_URL`
   - Değer: kopyaladığınız bağlantı
3. **Actions → NewsWallpaper → Run workflow** (`check`). Bir iki dakika sonra kurulum sayfasındaki **iPhone'a Ekle** düğmesi etkinleşir.

Güvenlik: Sistem bu değişkende yalnızca `https://www.icloud.com/shortcuts/` ile başlayan bağlantıları yayınlar; başka bir adres yazılırsa düğme görünmez.

## Kestirmeyi sonradan değiştirirseniz
Değişiklikten sonra yeniden **iCloud Bağlantısını Kopyala** deyin. Bağlantı değişirse `SHORTCUT_ICLOUD_URL`'yi güncelleyin. Mevcut kullanıcıların telefonundaki kopya **kendiliğinden güncellenmez**. Bu yüzden kestirmeyi sade tuttuk: tüm akıllı iş sunucu tarafında yapılıyor, kestirmenin değişmesine nadiren gerek olur.
