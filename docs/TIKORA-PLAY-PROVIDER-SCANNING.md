# TIKORA PLAY – gerçek içerik taraması ve sağlayıcı kurulumu

Bu modül yüklemeleri önce özel `tikora-play-quarantine` alanında tutar. Otomatik taramalar tamamlanmadan gönderinin `media_url` değeri herkese açık medya bağlantısına çevrilmez. Temiz sonuçtan sonra medya `media` bucket'ına kopyalanır ve hak kaydı `active` olur. Şüpheli, eşleşmiş veya sonucu alınamamış dosyalar `under_review` kalır.

## Bağlı sağlayıcılar

### ACRCloud – ses/müzik parmak izi
- ACRCloud File Scanning API kullanılır.
- Video dosyasındaki ses parçası da tarama için gönderilir.
- Ticari referans kayıtlarla eşleşmeler ve parça kimlikleri döner. Bir eşleşme otomatik telif ihlali kararı değildir; lisans ve hak bilgisi yönetici tarafından incelenmelidir.
- ACRCloud web sitesinde 14 günlük deneme hesabı sunuluyor. TIKORA için File Scanning projesi ve tarama konteyneri (container) oluşturulması gerekir.

### Hive – görsel, ses, konuşma/metin güvenliği
- Hive async task API kullanılır; video için visual, audio, OCR ve text modelleri; yalnızca ses için audio ve text modelleri istenir.
- Sonuçlar imzalı callback ile TIKORA'ya geri döner.
- Video görsel denetimi kareleri analiz eder. Sağlayıcı skoru TIKORA'nın moderasyon kurallarıyla değerlendirilir. Belirsiz sonuç yayınlanmaz, yönetici kuyruğuna alınır.
- Bu entegrasyon Hive V2 API'sinde ilgili modelleri etkinleştirilmiş bir proje anahtarı gerektirir. V3 Playground anahtarının V2 proje anahtarıyla aynı olduğunu varsaymayın.

## Supabase Edge Function Secrets

Supabase Dashboard → Edge Functions → Secrets bölümünde aşağıdaki gizli anahtarları ekleyin:

| Secret | Değer |
|---|---|
| `ACRCLOUD_BEARER_TOKEN` | ACRCloud File Scanning için geçerli Bearer erişim token'ı |
| `ACRCLOUD_CONTAINER_ID` | ACRCloud File Scanning konteyner kimliği |
| `ACRCLOUD_REGION` | `eu-west-1`, `us-west-2` veya `ap-southeast-1` |
| `HIVE_API_KEY` | Hive V2 projesinin API anahtarı |
| `HIVE_CALLBACK_SECRET` | Tercihen rastgele güçlü bir webhook sırrı; boş bırakılırsa HIVE_API_KEY'den türetilen imza kullanılır |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` ve `SUPABASE_SERVICE_ROLE_KEY` Supabase Edge Functions çalışma ortamından sağlanır; bunları GitHub'a veya istemci uygulamasına eklemeyin.

Anahtarları ekledikten sonra yönetici hesabından TIKORA PLAY → Yönetici incelemesi ekranına girip bekleyen içerikte **Tarama sonucunu yenile** düğmesine basın. Daha önce sağlayıcı anahtarı olmadığı için bekleyen kayıtlar bu işlemle yeniden taramayı başlatır.

## Yayın kuralı

Bir dosya otomatik olarak yalnızca:
1. ACRCloud taramasında eşleşme bulunmadıysa,
2. Hive görsel taraması temizse,
3. Hive ses/konuşma taraması temizse,
4. Hive metin/OCR taraması temizse

yayına alınır. Eşleşme, sağlayıcı hatası, zaman aşımı, eksik sonuç veya yüksek risk sınıfı varsa gönderi gizli kalır ve insan incelemesi gerekir. Yönetici onayı belgenin/itirazın incelenmesinden sonra özel dosyayı yayın bucket'ına taşır.

## Kapsam sınırları – dürüst teknik not

- ACRCloud'un entegre edilen kataloğu müzik/ses eşleşmesi içindir. Filmin görüntü sahnelerini veya tüm dizi bölümlerini küresel bir film parmak izi kataloğuyla eşleştirdiği anlamına gelmez.
- Film/dizi görüntü telifini geniş ölçekte tanımak için Pex/Vobile gibi hak sahibi katalogları ve platform ortaklığı/SDK erişimi gerekir. Bu ticari bağlantı henüz TIKORA hesabında kurulmuş değildir.
- Hive güvenlik sınıflandırmasıdır; telif veri tabanı değildir. Model yanılabilir; yüzde yüz güvenlik garantisi vermez.
- Supabase `media` bucket ve PLAY karantina bucket dosya sınırı şu anda 100 MiB. Uzun filmler/diziler için projenin plan ve bucket sınırları yükseltilmeli, gerekirse ayrı transcoding/CDN altyapısı kurulmalıdır.
- Tarama sağlayıcılarının kullanımı ölçüme/fiyatlandırmaya tabi olabilir. Deneme hesabı sonrasında üretim kullanımı için sağlayıcı şartları ve ücretleri onaylanmalıdır.
