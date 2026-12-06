begin;

-- TIKORA branded virtual gift catalogue. Source-only: do not apply to production
-- until the owner explicitly approves the migration and the app build.
alter table public.creator_gifts_catalog
  add column if not exists icon text not null default '🎁',
  add column if not exists description text not null default '';

drop policy if exists creator_gifts_catalog_read_active on public.creator_gifts_catalog;
create policy creator_gifts_catalog_read_active
  on public.creator_gifts_catalog for select to authenticated
  using (is_active = true);
grant select on public.creator_gifts_catalog to authenticated;

insert into public.creator_gifts_catalog
  (code,title,coin_price,icon,description,is_active,sort_order)
values
  ('tikora_spark','TIKORA Kıvılcımı',5,'✨','Küçük bir TIKORA parıltısı',true,10),
  ('neon_heart','Neon Kalp',10,'💜','Mor neon kalp',true,20),
  ('blue_heart','Mavi Kalp',20,'💙','Gökyüzü mavisi kalp',true,30),
  ('tikora_rose','TIKORA Gülü',30,'🌹','Özel TIKORA gülü',true,40),
  ('gold_star','Altın Yıldız',45,'🌟','Yayıncıya yıldızını gönder',true,50),
  ('coffee_break','Kahve Molası',60,'☕','Tatlı bir kahve hediyesi',true,60),
  ('neon_butterfly','Neon Kelebek',80,'🦋','Renkli neon kelebek',true,70),
  ('purple_flame','Mor Alev',100,'🔥','TIKORA mor alevi',true,80),
  ('lucky_clover','Şans Yoncası',150,'🍀','Şans getiren özel hediye',true,90),
  ('music_note','Ritim Yıldızı',200,'🎵','Yayına ritim kat',true,100),
  ('magic_wand','Sihirli Dokunuş',250,'🪄','TIKORA sihri',true,110),
  ('crystal_ball','Kristal Küre',350,'🔮','Parlayan kristal küre',true,120),
  ('royal_crown','Kraliyet Tacı',500,'👑','Yayıncıya kraliyet tacı',true,130),
  ('diamond_ring','Elmas Yüzük',700,'💍','Işıltılı elmas yüzük',true,140),
  ('golden_trophy','Altın Kupa',900,'🏆','Başarının TIKORA kupası',true,150),
  ('neon_car','Neon Spor Araba',1200,'🏎️','Neon ışıklı spor araba',true,160),
  ('rocket_launch','TIKORA Roketi',1600,'🚀','Yayını zirveye taşı',true,170),
  ('fireworks','Gökyüzü Şovu',2200,'🎆','Renkli havai fişek gösterisi',true,180),
  ('diamond_rain','Elmas Yağmuru',3000,'💎','Parıltılı elmas yağmuru',true,190),
  ('golden_eagle','Altın Kartal',4200,'🦅','Güçlü TIKORA kartalı',true,200),
  ('royal_lion','Kraliyet Aslanı',5500,'🦁','Cesur yayıncıya aslan',true,210),
  ('dragon_fire','Neon Ejderha',7000,'🐉','TIKORA ejderhası sahnede',true,220),
  ('super_yacht','Lüks Yat',9000,'🛥️','Denizlerin en özel hediyesi',true,230),
  ('golden_palace','Altın Saray',12000,'🏰','Yayıncıya altın saray',true,240),
  ('phoenix_rise','Anka Kuşu',15000,'🪽','Efsanevi yeniden doğuş',true,250),
  ('galaxy_portal','Galaksi Kapısı',20000,'🌌','Galaksiler arası TIKORA hediyesi',true,260),
  ('planet_tikora','TIKORA Gezegeni',28000,'🪐','Kendi gezegenini gönder',true,270),
  ('cosmic_unicorn','Kozmik Tekboynuz',38000,'🦄','Kozmik ve büyülü bir hediye',true,280),
  ('infinity_diamond','Sonsuz Elmas',50000,'♾️','Sonsuz ışıltı',true,290),
  ('tikora_legend','TIKORA Efsanesi',75000,'🌠','En özel TIKORA imza hediyesi',true,300)
on conflict (code) do update set
  title=excluded.title,
  coin_price=excluded.coin_price,
  icon=excluded.icon,
  description=excluded.description,
  is_active=excluded.is_active,
  sort_order=excluded.sort_order;

commit;
