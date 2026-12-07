# "Günün 5 Haberi" kestirmesi (yalnızca bir kez, yönetici için)

Bu kestirme, günün en önemli 5 haberinin görselini bir albüme koyar. iPhone'un **Photo Shuffle** (Fotoğraf Karıştırma) duvar kâğıdı bu albümü **her kilitlemede** sırayla gösterir (iOS 17.1 ve sonrası).

- Görseller: `https://ronabai.github.io/newswallpaper-ai/top/1.jpg` … `top/5.jpg` (her saat güncellenir; 1. sıra her zaman tek haber kestirmesindeki duvar kâğıdıdır)
- Liste: `https://ronabai.github.io/newswallpaper-ai/top.json`
- Yeterli önemli haber yoksa liste kendini tekrar eder; adresler hiçbir zaman boş kalmaz.

## Hazırlık
**Photos** uygulaması → **Albums** → **+** → **New Album** → ad: **Haber Duvar Kâğıdı**.

## Kestirme: "Günün 5 Haberi"
Shortcuts → **+** → adı **Günün 5 Haberi** yapın. Eylemleri **Search Actions** kutusuna adını yazarak bulun.

| # | Eylem | Ayarlar |
|---|---|---|
| 1 | **Find Photos** | **Add Filter** → **Album** · **is** · **Haber Duvar Kâğıdı** |
| 2 | **If** | Girdi: *Photos* (1. adım) · **has any value** |
| 3 | ↳ **Delete Photos** | Girdi: *Photos* |
| 4 | **End If** | *(Otherwise bloğu boş kalabilir)* |
| 5 | **Text** | Aşağıdaki 5 satır |
| 6 | **Split Text** | **New Lines** ile |
| 7 | **Repeat with Each** | Girdi: *Split Text* |
| 8 | ↳ **Get Contents of URL** | URL: *Repeat Item* |
| 9 | ↳ **Save to Photo Album** | Album: **Haber Duvar Kâğıdı** |
| 10 | **End Repeat** | |

5. adımdaki metin:
```
https://ronabai.github.io/newswallpaper-ai/top/1.jpg
https://ronabai.github.io/newswallpaper-ai/top/2.jpg
https://ronabai.github.io/newswallpaper-ai/top/3.jpg
https://ronabai.github.io/newswallpaper-ai/top/4.jpg
https://ronabai.github.io/newswallpaper-ai/top/5.jpg
```

## Kendi telefonunuzda test
1. Kestirmeyi çalıştırın. İnternet izni → **Always Allow**. Silme sorusu → **Delete Always** (görünmezse: kestirmenin **ⓘ** ayarlarında **Allow Deleting Without Confirmation**'ı açın). İlk çalıştırmada albüm boş olduğu için silme sorulmayabilir; ikinci çalıştırmada sorulur.
2. Albümde 5 görsel olmalı. Tekrar çalıştırın: hâlâ 5 olmalı (eskiler silinir, **Recently Deleted**'a gider ve 30 gün sonra kendiliğinden temizlenir).
3. Kilit ekranına basılı tutun → **+** → **Photo Shuffle** → **Album** → **Haber Duvar Kâğıdı** → **Shuffle Frequency: On Lock** → **Use Album** → **Add**.
4. Telefonu birkaç kez kilitleyip açın: her seferinde başka haber görünmeli.
5. **Automation** → **+** → **Time of Day** (ör. 07:30, Daily) → **Run Immediately** → **Günün 5 Haberi**.

> Denenmedi: Photo Shuffle'ın albüme sonradan eklenen görselleri hemen alıp almadığı Apple tarafından açıkça belgelenmemiş. Albüm güncellendikten sonra eski haber görünmeye devam ederse bize bildirin.

## Paylaşma
Kestirmeye basılı tutun → **Share** → **Copy iCloud Link** → bağlantıyı GitHub'da `SHORTCUT_TOP_ICLOUD_URL` değişkeni olarak ekleyin (Settings → Secrets and variables → Actions → **Variables**) veya Claude'a verin. Kurulum sayfasındaki "Günün 5 haberi" bölümü bağlantı eklenince görünür.

Başka bir iPhone'da albüm adı eşleşmezse Kestirmeler albümü seçmenizi isteyebilir; kurulum sayfası bu yüzden önce aynı adla albüm oluşturmayı söyler.
