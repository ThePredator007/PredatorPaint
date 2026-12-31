# PredatorPaint v3.0 — Kullanım Kılavuzu / User Guide

## 1. Uygulamayı Başlatma
- Masaüstü veya proje klasöründeki **`PredatorPaint.bat`** dosyasına çift tıklayarak ya da terminalde `npm start` komutuyla uygulamayı açabilirsiniz.
- Üst araç çubuğunun sağındaki **`TR / EN`** düğmesiyle arayüz dilini Türkçe ve İngilizce arasında anında değiştirebilirsiniz.

## 2. Claude Code, Antigravity ve Claude Desktop Bağlantısı
1. Üst çubuktan **MCP Bağlantısı** (`MCP Hub`) penceresini açın.
2. **Antigravity** veya **Claude Desktop** için tek tıkla kurulum düğmelerini kullanabilir; **Claude Code CLI** için penceredeki hazır komutu kopyalayıp çalıştırabilirsiniz:
   ```bash
   claude mcp add predatorpaint -s user -- node "C:\path\to\PredatorPaint\dist-mcp\index.js"
   ```
3. Güvenlik gereği yerel köprü yalnızca `127.0.0.1` üzerinden rastgele üretilen `bridge.token` ile kimlik doğrulaması yapar ve tarayıcı `Origin` başlığı taşıyan yabancı WebSocket isteklerini reddeder.

## 3. Tasarım Stüdyosu, Şablonlar ve Canlı Token Sistemi
- **Hızlı Şablonlar (Sol Panel):** `+ HUD Taktik Paneli`, `+ Ahşap Pano`, `+ Eski Mektup`, `+ Envanter Slotu`, `+ Oyun Butonu`, `+ Can / Mana Barı` ve `+ Vektör Kalkan Amblem` şablonlarını tek tıkla sahneye ekleyebilirsiniz.
- **Canlı Renk ve Font Tokenları (`tokenRef`):** Sol paneldeki renk çiplerine tıklayarak seçili katmanı ilgili tokena bağlayabilirsiniz. Çipin üzerindeki renk seçiciden token rengini değiştirdiğinizde, o tokena bağlı tüm paneller, kenarlıklar ve yazılar aynı anda güncellenir.
- **Kalem Tableti & Vektör Ölçekleme:** Çizim fırçası `PointerEvent.pressure` kalem basıncını okur; `path` düğümleri yeniden boyutlandırıldığında vektör koordinatları orantılı olarak ölçeklenir.

## 4. Sinematik Animasyon, Eğri Düzenleyici, IK ve Ses
- Üst çubuktan **Hikaye & Çizgi Animasyon** moduna geçtiğinizde altta gelişmiş zaman çizelgesi açılır:
  - **Katman Başına Keyframe Satırları:** Seçili bir düğüme `+ Seçiliye Keyframe` düğmesiyle mevcut karede anahtar kare ekleyebilir, yeşil elmas (`◆`) işaretlerini **sürükleyerek** başka bir kareye taşıyabilir veya tıklayarak üstteki **Eğri Düzenleyici** (`Linear`, `Ease In`, `Ease Out`, `Ease In-Out`, `Back`, `Elastic`, `Hold`, `Cubic-Bezier`) üzerinden geçiş eğrisini ayarlayabilirsiniz.
  - **Ses & Dalga Biçimi:** `add_audio_track` ile eklenen `.wav`/`.ogg` ses dosyalarının dalga biçimi (waveform) zaman çizelgesinin alt satırında karelerle hizalı olarak görünür.

## 5. Dışa Aktarma (MP4 Video, Katmanlı PNG ve Unity 6)
- **Video (`export_video`):** Paketlenmiş FFmpeg ile kare atlamadan **1080p H.264 `.mp4` (+ses)**, saydam alfa kanallı **VP9 `.webm`** veya **`.gif`** üretir.
- **Unity 6 UI Paketi (`export_unity_bundle`):** UXML/USS + karmaşık düğümler için hazır PNG sprite'lar + Unity 6 içinde tek tıkla uGUI Canvas ve TextMeshPro prefab'ı kuran `Editor/PredatorPaintImporter.cs` betiğini dışa aktarır.

## UI Kit
Sol panelde "Hızlı Oyun Parçaları" altındaki **+ UI Kit...** listesinden bir stil seçin: bütün parçaların olduğu yeni bir sayfa açılır. Yapay zekaya "taş stilinde duraklatma menüsü yap" veya "bu ekranı ahşaba çevir, ana renk mor olsun" diyebilirsiniz. Parçalar her boyutta net kalır; Unity'ye çalışan buton, bar, sekme, onay kutusu ve kaydırıcı olarak gider.

## Ekran kontrolü
Yapay zekaya "ekranları kontrol et" deyin. Taşan veya okunmayan yazıları, küçük düğmeleri, eğri dizilmiş parçaları, çentiğin altında kalanları ve başka ekran oranlarında (21:9, 4:3, telefon) bozulan yerleri bulur, resmin üstünde numarayla gösterir: kırmızı hata, sarı uyarı. "Düzelt" derseniz yazı boyu, yazı rengi ve küçük kaymaları kendisi düzeltir; tek geri alma ile eski haline döner. Telefon veya konsol oyunu yapıyorsanız bunu söyleyin, ölçüler ona göre değişir.

## UI efektleri
Yapay zekaya "bu ekrana efekt ekle" deyin. Ana düğmenin üstünden ışık geçer, nadir eşyalar parlar, can barının kaybolan kısmı eriyerek azalır, yetenekler saat gibi dolar, hasar sayıları fırlar, ekranlar stile uygun bir geçişle açılır. Ödül için "ödül ekranı yap" deyin: sandık sallanır, açılır, eşyalar içinden uçar. Tek bir parçaya da istenebilir: "sadece Oyna düğmesi parlasın". Zaman çizelgesini oynatınca görürsünüz, GIF veya video olarak kaydedebilirsiniz. Unity'de parlama ve açılışlar kendiliğinden çalışır; can, hasar, bekleme süresi ve ekran geçişi için oyundan tek satır çağrı yeterlidir.

## Hazır ekranlar
Yapay zekaya "taş stilinde envanter ekranı yap, eşyalar şunlar olsun" demeniz yeter. Ana menü, duraklatma, HUD, envanter, mağaza, yetenek ağacı, diyalog, ayarlar, zafer, yenilgi ve ödül ekranları hazırdır; her biri yeni bir sayfada açılır. Eşyaların 3D ikonları ve karakterinizin portresi kendiliğinden yerine konur (Blender gerekir). Telefon oyunu için "dik ekran" deyin. Sonradan her parçayı ayrı ayrı değiştirebilir, ekranı başka bir stile çevirebilirsiniz.
