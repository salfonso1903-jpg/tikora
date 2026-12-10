# TIKORA — Google Play mağaza hazırlığı (tr-TR)

> Durum: Taslak. Kimlik doğrulaması, mağaza kaydı ve Google Play incelemesi tamamlanmadan yayınlanmış veya indirilebilir değildir.

## Uygulama bilgileri
- Uygulama adı: TIKORA
- Paket kimliği: `com.tikora.app` (mevcut GitHub Actions derleme iş akışında tanımlı; Play Console kaydıyla birebir doğrulanmalı)
- Varsayılan dil: Türkçe (`tr-TR`)
- Önerilen kategori: Sosyal
- Yayınlama hedefi: Önce kapalı test; ardından uygunluk sağlanırsa ön kayıt / üretim hazırlığı.

## Kısa açıklama (80 karakter sınırına uygun taslak)
Fotoğraf, video, hikâye ve mesajlarla sosyal çevreni TIKORA'da keşfet.

## Tam açıklama
TIKORA, içeriklerini paylaşabileceğin ve diğer kullanıcılarla etkileşim kurabileceğin sosyal bir platformdur.

• Gönderiler: Fotoğraf ve videolarını paylaş.
• Hikâyeler: Günlük anlarını hikâyelerinde yayınla.
• Reels: Kısa video akışında içerikleri keşfet.
• Keşfet ve arama: Kullanıcıları ve yeni içerikleri bul.
• Etkileşim: Takip et, beğen, yorum yap ve içerikleri kaydet.
• Mesajlaşma: Diğer kullanıcılarla özel sohbetler ve grup sohbetleri gerçekleştir.
• Bildirimler: Hesabındaki etkileşimlerden haberdar ol.
• Profil: Kullanıcı adını, fotoğrafını ve profil bilgilerini düzenle.

TIKORA'yı indir, hesabını oluştur ve topluluğa katıl.

## Mağaza görselleri — hazırlanacak dosyalar
- Uygulama simgesi: 512 × 512 px, PNG, 32-bit, şeffaflık olmadan.
- Öne çıkan grafik: 1024 × 500 px.
- Telefon ekran görüntüleri: En az 2 adet; gerçek uygulamadan, güncel sürümden alınmalı. Önerilen set: ana akış, hikâyeler, Reels, Keşfet, mesajlar, profil.
- Görsellerde henüz yayınlanmamış özellikler veya çalıştığı doğrulanmamış ekranlar gösterilmemeli.
- Video tanıtım bağlantısı: Şimdilik yok.

## Gizlilik ve politika bağlantıları
- Gizlilik politikası dosyası depoda: `www/privacy.html`
- Hesap silme sayfası dosyası depoda: `www/account-deletion.html` (yayın URL'si ve erişilebilirliği doğrulanmalı).
- Play Console'a girilecek herkese açık HTTPS URL'leri henüz doğrulanmadı.
- Gizlilik politikası mevcut haliyle yayın için hazır değil: işletmecinin yasal adı, posta adresi ve gizlilik iletişim kanalı boş; çocuklara yönelik politika/yaş hedeflemesi de tamamlanmalı.
- Veri Güvenliği formu, gerçek uygulama davranışı ve kullanılan SDK'lar tek tek doğrulanarak doldurulmalı; bu taslak formun yerine geçmez.

## Yayından önce tamamlanacaklar
1. Play Console geliştirici kimlik doğrulamasının tamamlanması.
2. Play Console'da `com.tikora.app` paket kimliğine sahip uygulama kaydının oluşturulması/doğrulanması.
3. Uygulamanın güncel sürümünün gerçek cihazlarda test edilmesi; çökme, giriş, medya yükleme, mesajlaşma, izinler ve hesap silme akışlarının kontrolü.
4. Google Play için AAB üretimi ve kalıcı yükleme anahtarıyla imzalanması. Depodaki iş akışı dört GitHub Actions sırrı olmadan AAB üretimini atlar: `TIKORA_UPLOAD_KEYSTORE_BASE64`, `TIKORA_UPLOAD_STORE_PASSWORD`, `TIKORA_UPLOAD_KEY_ALIAS`, `TIKORA_UPLOAD_KEY_PASSWORD`.
5. Mağaza simgesi ve ekran görüntülerinin gerçek son sürümden alınması.
6. Gizlilik politikası, hesap silme URL'si, destek e-postası ve geliştirici iletişim bilgilerinin tamamlanması.
7. İçerik derecelendirmesi, hedef kitle, reklam beyanı, Veri Güvenliği ve uygulama erişimi formlarının doğru şekilde doldurulması.
8. Kullanıcı tarafından oluşturulan içerikler için şartlar, şikâyet etme, engelleme ve moderasyon süreçlerinin Play politikalarına uygunluğunun doğrulanması.
9. Önce kapalı test sürümünün yüklenmesi ve test geri bildirimlerinin değerlendirilmesi.

## Önemli notlar
- Bu metin mağaza listeleme taslağıdır; uygulama kaydı oluşturmaz, AAB derlemez veya Play Console'a yükleme yapmaz.
- Ürün/abonelik, mavi tik, jeton veya reklam gelirleri bu mağaza açıklamasında vaat edilmemiştir. Bunlar ancak gerçek cihazda ve Play test ortamında doğrulandıktan sonra ilgili ekranlarda ve beyanlarda tanımlanmalıdır.
- Kullanıcıya gösterilecek fiyatlar ve ödeme akışları, Play Console ürün yapılandırmasıyla birebir aynı olmalıdır.
