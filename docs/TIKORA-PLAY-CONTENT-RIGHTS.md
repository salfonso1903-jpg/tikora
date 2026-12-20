# TIKORA PLAY – Kullanıcı İçeriği ve Hak İzni Taslağı

> Bu metin ürün gereksinimi ve avukat incelemesi için taslaktır; yayıma alınmadan önce Türkiye'de fikrî mülkiyet ve internet hukuku alanında çalışan bir avukat tarafından son hâline getirilmelidir.

## Amaç
TIKORA PLAY; kullanıcıların video, film, dizi bölümü, çizgi film/animasyon, müzik/ses, belgesel, spor, oyun ve diğer görsel-işitsel içerikleri yükleyebildiği bir kullanıcı içerik alanıdır.

## Yükleyenin beyan ve garantileri
Yükleyen kişi:
1. İçeriğin hak sahibi olduğunu veya TIKORA'da yükleme, barındırma, çoğaltma, teknik format dönüşümü, herkese açık iletim ve talep üzerine erişim için gerekli izinleri aldığını beyan eder.
2. İçeriğin müzik bestesi/sözleri, ses kaydı, icra, film, senaryo, görüntü, fotoğraf, karakter, çizim, altyazı, dublaj, marka ve kişilik hakları dâhil üçüncü kişi haklarını ihlal etmediğini beyan eder.
3. İzin/lisans belgesi, hak sahibi bilgisi, kaynak ve gerekli atıf bilgilerini doğru şekilde sunar.
4. TIKORA'ya, hizmetin işletilmesi ve kullanıcıların içeriği oynatabilmesi için gerekli olan, dünya çapında, münhasır olmayan, alt lisanslanabilir (yalnızca barındırma/CDN/teknik hizmet sağlayıcılarına), ücretsiz bir teknik kullanım izni verir. İçeriğin mülkiyeti yükleyende/hak sahibinde kalır.
5. Geçerli hak ihlali bildirimi geldiğinde TIKORA'nın içeriği geçici olarak görünmez yapabileceğini, inceleyebileceğini ve hukuka aykırılık doğrulanırsa kaldırabileceğini kabul eder.
6. Yanlış beyan nedeniyle doğabilecek taleplerden yürürlükteki hukuk çerçevesinde sorumlu olduğunu kabul eder.

## Kabul edilmeyen yüklemeler
- Hak sahibinin izni olmayan film, dizi, çizgi film, müzik, klip veya TV yayını.
- Sadece internette bulunuyor, satın alınmış, TV'de yayınlanmış veya başka platformda paylaşılmış olması nedeniyle yeniden yükleme hakkı doğduğu sanılan içerikler.
- Lisans koşulları TIKORA'nın kullanım biçimine izin vermeyen Creative Commons veya diğer lisanslı eserler.
- Kamu malı olduğu iddia edilen ancak ülke, eser türü ve koruma süresi doğrulanmamış içerikler.

## Hak ihlali bildirimi / kaldırma süreci
Hak sahibi veya yetkili temsilci; içerik bağlantısı, hak sahipliği açıklaması, iletişim bilgisi, ihlalin açıklaması ve varsa yetki/tescil/lisans belgeleriyle bildirim yapabilir. TIKORA bildirimi kayıt altına alır, gerekli hâllerde içeriği geçici olarak sınırlar, yükleyenden karşı belge ister, kararı ve gerekçesini kaydeder. Tekrarlayan veya kasıtlı ihlallerde hesap kısıtlaması uygulanabilir. Kaldırma ve itiraz süreleri, yürürlükteki mevzuat ve avukat onaylı operasyon prosedürüne göre belirlenmelidir.

## Ürün uygulaması
- Yükleme sırasında içerik kategorisi, hak dayanağı ve zorunlu beyan kaydedilir.
- Hak beyanı olmadan TIKORA PLAY içeriği yayımlanmaz.
- İçerik başına hak kaydı tikora_play_rights tablosunda saklanır.
- Kullanıcılar oynatıcı içinden telif/hak ihlali bildirimi gönderebilir.
- İnceleme durumu: active, under_review, removed.
- Otomatik eşleştirme veya parmak izi sistemi yoksa bu beyan tek başına içeriğin gerçekten lisanslı olduğunu kanıtlamaz; manuel inceleme ve hak sahibi bildirimi süreci gerekir.

## Kapsam dışı
Bu taslak, TIKORA'ya üçüncü taraf kataloglarının haklarını vermez. Büyük plak şirketlerinin kayıtları, stüdyo filmleri, televizyon dizileri ve çizgi filmler ancak hak sahiplerinden uygun izin alınırsa yayımlanabilir.


## Moderasyon uygulama notları – 20 Aralık 2026

### Yükleme ve otomatik ön kontrol
- Kategoriler: video, Shorts, film, dizi/bölüm, çizgi film/animasyon, müzik, müzik videosu, podcast, fragman, belgesel, spor, oyun, eğitim ve diğer.
- Canlı yayın mevcut canlı yayın akışını kullanır; normal dosya yüklemesi değildir.
- Büyük medya transferleri için TUS ile parça parça ve tekrar denenebilir yükleme kullanılır.
- Mevcut `media` bucket sınırı 100 MiB'dir. Bu sınır artırılmadıkça tam uzunlukta yüksek kaliteli filmler çoğunlukla yüklenemez. Supabase Storage global dosya sınırı ve plan kotası ayrıca geçerlidir.
- Otomatik ön kontrol dosya türü/ boyutu, hak beyanı, başlık/açıklama/dosya adı metinlerindeki risk terimleri ve içerik kategorisini değerlendirir.
- Üçüncü kişi izni, Creative Commons, kamu malı beyanı ve yüksek telif riski taşıyan müzik/film/dizi/çizgi film/fragman/podcast türleri yönetici kuyruğuna gider.
- Temiz metaveri kontrolü telif eşleşmesi veya zararlı görüntü/ses analizi değildir. Bu kaynak kodunda ticari müzik/film parmak izi veri tabanı veya görsel-işitsel AI moderasyon servisi bağlı değildir. Bu nedenle kullanıcı tarafından gizlenen/başlıkta belirtilmeyen zararlı görüntüyü ya da hak sahibi kaydındaki ses/video eşleşmesini yüzde yüz yakaladığı iddia edilmez.

### Belge ve yönetici incelemesi
- Hak sahibinden yazılı izin seçeneği, PDF/JPG/PNG/WebP belge yüklemesini zorunlu tutar. Kanıtlar herkese açık medya klasöründe değil, özel `tikora-rights-evidence` bucket'ında saklanır.
- Bu kanıtlara yalnızca yükleyen hesap ve yetkili TIKORA yöneticileri erişebilir.
- `s.alfonso1903@gmail.com` adresi mevcut Auth hesabıyla eşleştirilerek owner yönetici olarak kaydedilir.
- Yönetici paneli, bekleyen telif kayıtlarını ve kullanıcı şikâyetlerini listeler; içerik onaylama, reddetme/kaldırma ve bildirimleri kapatma işlemlerini kaydeder.
- Onaylanmamış veya kaldırılmış TIKORA PLAY gönderileri diğer kullanıcıların akışından veritabanı RLS kuralıyla gizlenir. Yükleyen kendi gönderisini inceleme süresince görmeye devam edebilir.

### Kaldırma ve şikâyet
- Oynatıcıdan telif, uygunsuz/cinsel içerik, şiddet/nefret, çocuk güvenliği, yasa dışı faaliyet ve diğer başlıklarında bildirim gönderilebilir.
- Bildirim; bildiren hesabı, içerik kaydını, açıklamayı, hak iddia edilen eser adını ve isteğe bağlı kanıt bağlantısını tutar.
- Raporları yalnızca yönetici rolü inceleyebilir ve çözüm notunu kaydedebilir.

Bu uygulama teknik bir koruma katmanıdır; hukuki uygunluk garantisi değildir. Kamu malı, bölgesel lisans, müzik bestesi/kaydı/icrası ve film/dizi dağıtım hakları ayrı ayrı doğrulanmalıdır. Yayına geçmeden önce Türkiye'de fikrî mülkiyet ve internet hukuku alanında çalışan avukatın politika ve kaldırma prosedürünü incelemesi gerekir.
