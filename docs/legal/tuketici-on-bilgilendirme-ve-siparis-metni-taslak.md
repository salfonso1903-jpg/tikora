# TIKORA MARKET – TÜKETİCİ ÖN BİLGİLENDİRME VE SİPARİŞ METİNLERİ TASLAĞI

> Sipariş öncesi dinamik alanlarla gösterilmelidir. Gerçek satıcı/işletmeci bilgileri doldurulmadan ve hukukçu kontrolünden geçmeden yayına alınamaz.

## A. Sipariş öncesi bilgilendirme alanları
- **Satıcı:** {{seller_legal_name}}, {{seller_address}}, {{seller_phone}}, {{seller_email}}, {{seller_tax_or_mersis_if_applicable}}
- **Pazaryeri işletmecisi:** {{marketplace_legal_name}}, {{marketplace_address}}, {{marketplace_contact}}
- **Ürün:** {{product_title}}, {{variant}}, {{quantity}}, {{key_features}}
- **Fiyat:** {{unit_price}}, {{taxes_included_total}}, {{shipping_fee}}, {{other_mandatory_costs}}, {{grand_total}}, {{currency}}
- **Ödeme:** {{payment_method}}, {{payment_provider}}
- **Teslimat:** {{estimated_delivery_range}}, {{carrier_if_known}}, {{delivery_address}}
- **Cayma/iade:** {{withdrawal_period_and_method}}, {{return_address}}, {{return_shipping_cost_rule}}, {{legal_exceptions_if_applicable}}
- **Başvuru:** {{seller_contact}}, {{marketplace_support_contact}}
- **Sözleşme sürümleri:** {{distance_sales_contract_version}}, {{pre_information_version}}, {{returns_policy_version}}

## B. Ödeme öncesi onay metni
“Tüm sipariş kalemlerini, satıcı bilgilerini, teslimat adresini, vergiler ve kargo dâhil toplam tutarı kontrol ettim. Ön bilgilendirme ve mesafeli satış sözleşmesini görüntüleyip kaydedebildim. Ödeme yükümlülüğü doğuran siparişi onaylıyorum.”

Gerekli onay kutuları ayrı ve önceden işaretlenmemiş olmalıdır:
- [ ] Ön bilgilendirmeyi okudum ve kopyasına erişebildim.
- [ ] Mesafeli satış sözleşmesini okudum ve kabul ediyorum.
- [ ] Yalnızca mevzuatın aradığı özel dijital içerik/hizmet durumunda açık ifa onayı veriyorum: [özel akış].

Pazarlama/elektronik ileti izni sipariş onayından ayrı, isteğe bağlı ve önceden işaretlenmemiş olmalıdır.

## C. Sipariş tamamlandı bildirimi
“Siparişiniz alındı. Sipariş numarası: {{order_number}}. Satıcı: {{seller_name}}. Ürünler: {{items}}. Toplam: {{grand_total}}. Ödeme durumu: {{payment_status}}. Sözleşme kopyanız hesabınızda ve {{email}} adresinde erişilebilir olacaktır. Destek: {{support_contact}}.”

Ödeme sağlayıcısından doğrulanmış sonuç gelmeden “ödeme alındı” denmemelidir. Ödeme durumu yalnızca sunucu tarafından doğrulanmış kayıttan gösterilmelidir.

## D. Birden fazla satıcılı sepet
Birden fazla satıcı varsa her ürün kalemi için satıcı adı, teslimat, cayma/iade adresi ve tutar dağılımı açıkça gösterilir.

## E. Sipariş kaydı
Gösterilen metin sürümü, sipariş anındaki satıcı/ürün bilgileri, toplam tutar, onay zamanı ve tüketiciye sunulan kopya referansı denetlenebilir biçimde saklanır. Kart numarası, CVV veya ödeme parolası saklanmaz.

## F. Uygulama gereklilikleri
- Kritik alan eksikse sipariş/ödeme adımı açılmaz.
- Fiyat ve stok sunucuda yeniden hesaplanır.
- Sözleşme sürümü ve onay kaydı siparişle ilişkilendirilir.
- Önceden seçili onay kutusu kullanılmaz.
- Placeholder alanlar üretimde asla gösterilmez.

Sürüm: 0.1 – Taslak
