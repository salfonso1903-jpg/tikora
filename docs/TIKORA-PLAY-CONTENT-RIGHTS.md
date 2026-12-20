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


## Navigation, uploads and external provider adapters – 20 December 2026

- PLAY categories now write their own browser-history entries. Android/browser Back restores the previous PLAY category first, then returns to the previous application screen.
- The PLAY hero is a three-slide touch carousel (swipe, dots, arrow keys).
- PLAY files now use the separate public `tikora-play-media` bucket, resumable TUS uploads and a 5 GiB per-object bucket limit. The old `media` bucket and profile/feed upload limits are unchanged. The project-wide Storage plan cap still applies.
- Supported media MIME types include MP4/MOV/WebM/MKV/AVI/WMV/MPEG/3GP and MP3/M4A/AAC/WAV/OGG/FLAC, depending on the uploading device/browser codec support.

### External scanning adapters
The deployed `tikora-play-scan` Edge Function is authenticated with the uploader's Supabase session and uses the service-role key only server-side. It never exposes provider keys to the Android client. New PLAY content is always created as `under_review`; a scan response by itself does not automatically make it public.

Configure these values only in Supabase Edge Function Secrets (never in the app or Git):
- `HIVE_VISUAL_API_KEY`: a Hive Visual Moderation project key.
- `HIVE_VISUAL_MODELS`: comma-separated model names enabled for that Hive project. The project must have image/video visual moderation enabled.
- `ACRCLOUD_API_TOKEN`: ACRCloud Console API bearer token.
- `ACRCLOUD_FS_CONTAINER_ID`: ACRCloud File Scanning container id with the appropriate music/copyright reference buckets and rights metadata enabled.
- `ACRCLOUD_REGION`: `eu-west-1`, `us-west-2` or `ap-southeast-1`, according to the container region.

Hive receives uploaded video URLs for asynchronous visual moderation. Its frame analysis can identify supported risk classes, but predictions are probabilistic and require platform thresholds and human review. ACRCloud scans stand-alone uploaded audio files against the configured audio fingerprint catalogue. The current adapter does not extract the audio soundtrack from a video file. It also does not contain a full visual fingerprint catalogue for feature films/TV episodes, so film/series rights still require manual evidence and approval.

Without these provider credentials/configuration, the Edge Function reports `provider_setup_required` and leaves each upload hidden in the review queue. This fail-closed behavior is intentional; it does not pretend that an unconfigured scan ran. A provider match is a review signal, not conclusive proof of infringement, and a no-match is not proof that the uploader owns the work.


## Gerçek sağlayıcı taraması – Hive ve ACRCloud

- Supabase Edge Function `tikora-play-scan` video yüklemelerinde Hive için `visual,audio,text,ocr` modellerini; yalnız ses yüklemelerinde `audio,text` modellerini ister. Model listesi `HIVE_MODELS` ile özelleştirilebilir. Hive projesinde istenen modellerin ayrıca etkin olması ve `HIVE_VISUAL_API_KEY` veya `HIVE_API_KEY` gizlisinin Supabase Function Secrets bölümünde bulunması gerekir.
- Hive'ın ses moderasyonu transkripsiyon ve konuşma moderasyonu yapar. Resmî belgelerde listelenen diller arasında Türkçe bulunmadığından Türkçe konuşma denetimi garanti edilmez.
- ACRCloud File Scanning, `ACRCLOUD_API_TOKEN`, `ACRCLOUD_FS_CONTAINER_ID`, doğru `ACRCLOUD_REGION` ve lisanslı/referans ses kataloğu ister. Ses yüklemeleri `audio_url` ile taranır.
- Video içindeki müzik telifini ACRCloud ile karşılaştırmak için MP4 içinden ses akışını çıkaran bir medya işçisi gereklidir. Mevcut Edge Function bunu yapmaz ve bu adım tamamlanmış gibi gösterilmez.
- Sağlayıcı anahtarı/modeli bulunmadığında tarama sonucu `provider_setup_required` / `not_configured` olarak kalır; içerik herkese açılmaz. Sağlayıcıdan temiz sonuç gelmesi de lisans veya telif hakkı sahipliğinin hukuki kanıtı değildir.
- ACRCloud container engine 1/3 ile fingerprint/cover song algılama, traverse/points policy ve lisanslı referans bucket yapılandırması gerektirir.
