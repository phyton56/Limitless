# OdakKalkan — Gerçek Tam Ekran iPhone Uygulaması (`.ipa`) Kurulum Rehberi

Bu proje, Safari'nin alt/üst çubukları **hiç olmadan**, tıpkı gerçek bir mobil uygulama gibi tam ekran çalışan kendi iPhone uygulamanı (`OdakKalkan`) kurmanı sağlar.

---

## Seçenek 1: Windows Bilgisayarın Varsa (Mac Gerekmez — 5 Dakika)

Apple `.ipa` dosyasını sadece macOS ortamında derlediği için projeye **ücretsiz bulut derleyici** (`.github/workflows/build-ios-ipa.yml`) ekledik:

1. Ücretsiz bir [GitHub](https://github.com) hesabında yeni bir depo (**Private** seçebilirsin) oluştur ve bu `odak-kalkan` klasörünü yükle.
2. GitHub'da üstten **Actions** sekmesine gir → **Build OdakKalkan iOS IPA** işinin bitmesini (2 dk) bekle → en alttaki **`OdakKalkan-iOS-IPA`** dosyasını indir (içinden `OdakKalkan.ipa` çıkar).
3. Windows bilgisayarına ücretsiz **Sideloadly** (veya bir kez kurup sonra bilgisayarsız Wi-Fi'den yenileyebilen **SideStore**) programını indir.
4. iPhone'unu kablo ile bilgisayara bağla, `OdakKalkan.ipa` dosyasını Sideloadly üzerine sürükle, kendi Apple ID'ni gir ve **Start**'a bas.
5. iPhone'da **Settings → General → VPN & Device Management** kısmından kendi Apple ID profiline **Trust** (Güven) ver.

---

## Seçenek 2: Mac Bilgisayarın Varsa (2 Dakika)

Terminalde `odak-kalkan` klasörüne girip şu iki komutu çalıştır:

```bash
npm run build
cd ios-app && brew install xcodegen && xcodegen generate && open OdakKalkan.xcodeproj
```

Xcode açıldığında üstten kendi iPhone'unu seç, **Signing & Capabilities** kısmında kendi Apple ID'ni (**Team**) seç ve **▶ (Run)** butonuna bas.

---

## Son Adım: Normal Instagram / YouTube / TikTok'a Basınca Direkt OdakKalkan Açılsın

Artık **Safari'ye değil, doğrudan kendi tam ekran uygulamana** yönlendireceksin:

1. iPhone'da **Shortcuts** uygulamasını aç → **Automation** → **`+`** → **App**.
2. **Instagram**'ı seç → **`Is Opened`** ve **`Run Immediately`** işaretli olsun → **Next**.
3. **New Blank Automation** → **`Open URLs`** ekle ve şunu yaz → **Done**:
   * **Instagram:** `odakkalkan://instagram`
   * **YouTube:** `odakkalkan://youtube`
   * **TikTok:** `odakkalkan://tiktok`
4. **Ayrı "Kalkan Ayarları" (15 dk Mola) İkonu İçin:** Shortcuts uygulamasında yeni bir kısayol oluştur → **`Open URLs`** → `odakkalkan://settings` yaz → Paylaş → **`Add to Home Screen`** de. *(Ayrıca Instagram'da **Profil → Ayarlar** ekranının en üstünde de Kalkan Ayarları butonu görünür.)*
