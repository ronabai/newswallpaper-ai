# Paylaşılabilir Kestirmeyi Oluşturma (yalnızca bir kez, yönetici için)

Bu kestirmeyi **bir kez** kendi iPhone'unuzda oluşturup iCloud bağlantısıyla paylaşırsınız. Diğer kullanıcılar bunu yapmaz: kurulum sayfasındaki **iPhone'a Ekle** düğmesine dokunup **Kestirme Ekle** derler.

- Kurulum sayfası: `https://ronabai.github.io/newswallpaper-ai/kur/`
- Kestirmenin okuduğu adres: `https://ronabai.github.io/newswallpaper-ai/latest.json`

> Eylem adları iOS sürümüne ve diline göre küçük farklılıklar gösterebilir; parantez içinde İngilizce adları var. Eylemleri **Eylem Ara** kutusuna adlarını yazarak bulursunuz. Değişkenleri seçmek için alana dokunup **Değişken Seç**'i kullanın.

## Kestirme: "Haber Duvar Kâğıdı"

Kestirmeler → **+** → üstteki adı **Haber Duvar Kâğıdı** yapın (simge önerisi: fotoğraf, renk: koyu).

| # | Eylem | Ayarlar |
|---|---|---|
| 1 | **URL** (URL) | `https://ronabai.github.io/newswallpaper-ai/latest.json` |
| 2 | **URL'nin İçeriğini Al** (Get Contents of URL) | Girdi: 1. adımın URL'si |
| 3 | **Sözlük Değerini Al** (Get Dictionary Value) | Anahtar: `id` · Sözlük: *URL'nin İçeriği* |
| 4 | **Değişkeni Ayarla** (Set Variable) | Ad: `YeniID` |
| 5 | **Dosya Al** (Get File) | Klasör: **Kestirmeler** · Yol: `haber_son.txt` · **Bulunamazsa Hata Göster: KAPALI** |
| 6 | **Girdiden Metin Al** (Get Text from Input) | Girdi: *Dosya* |
| 7 | **Değişkeni Ayarla** | Ad: `EskiID` |
| 8 | **Eğer** (If) | `EskiID` · **şudur** (is) · `YeniID` |
| 9 | ↳ **Bu Kestirmeyi Durdur** (Stop This Shortcut) | *(Eğer bloğunun içinde.) Görsel değişmediyse hiçbir şey indirilmez.* |
| 10 | **Eğer Sonu** (End If) | *(Değilse bloğunu silebilir veya boş bırakabilirsiniz)* |
| 11 | **Sözlük Değerini Al** | Anahtar: `download_url` · Sözlük: *URL'nin İçeriği* (2. adım) |
| 12 | **URL'nin İçeriğini Al** | Girdi: *Sözlük Değeri* (görsel indirilir) |
| 13 | **Duvar Kâğıdı Fotoğrafını Ayarla** (Set Wallpaper Photo) | Girdi: 12. adım · **Kilit Ekranı** · eylemi genişletin: **Önizlemeyi Göster: KAPALI**, **Konuyu Kırp: KAPALI** |
| 14 | **Metin** (Text) | İçerik: `YeniID` |
| 15 | **Dosyayı Kaydet** (Save File) | Klasör: **Kestirmeler** · Alt yol: `haber_son.txt` · **Üzerine Yaz: AÇIK** · **Nereye Kaydedileceğini Sor: KAPALI** |
| 16 | **Eğer** | `EskiID` · **değeri yok** (does not have any value) — *yalnızca ilk çalıştırmada doğru olur* |
| 17 | ↳ **Uyarı Göster** (Show Alert) | Başlık: `Son adım: otomatik güncelleme` · Mesaj (aşağıda) · **İptal Düğmesini Göster: KAPALI** |
| 18 | ↳ **Uygulamayı Aç** (Open App) | **Kestirmeler** |
| 19 | **Eğer Sonu** | |

17. adımdaki mesaj:
```
Duvar kâğıdınız güncellendi. Her gün kendiliğinden güncellenmesi için:
Otomasyon → + → Günün Saati → 07:30, Günlük → Hemen Çalıştır → Haber Duvar Kâğıdı.
Tamam'a dokununca Kestirmeler açılacak.
```

### Kendi telefonunuzda test
1. Kestirmeye dokunup çalıştırın. **İnternet** ve **duvar kâğıdı** izinlerine **"Her Zaman İzin Ver"** deyin.
2. Kilit ekranı değişmeli ve 17. adımdaki uyarı çıkmalı (ilk çalıştırma).
3. Hemen tekrar çalıştırın: hiçbir şey olmamalı, çünkü görsel aynı ve 9. adımda duruyor.
4. **iOS 18 notu:** 13. adım ara ara `extensionKit error 2` hatası verirse, 13. adımı alt alta bir kez daha ekleyin.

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
