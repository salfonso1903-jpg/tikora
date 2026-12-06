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


-- Harden gift sending: the recipient must own an active live stream at send time.
create or replace function public.tikora_send_virtual_gift(
  p_creator_id uuid, p_gift_id uuid, p_quantity integer default 1
)
returns table(event_id uuid, new_balance bigint, coins_spent bigint)
language plpgsql
security definer
set search_path = ''
as $
declare
  v_sender uuid := auth.uid();
  v_price integer;
  v_total bigint;
  v_balance bigint;
  v_creator_balance bigint;
  v_event uuid;
begin
  if v_sender is null then raise exception 'Oturum gerekli'; end if;
  if p_creator_id is null or p_creator_id=v_sender then raise exception 'Geçersiz alıcı'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100 then raise exception 'Geçersiz adet'; end if;
  if not exists (
    select 1 from public.live_streams
    where user_id=p_creator_id and status='live'
  ) then raise exception 'Hediye yalnızca aktif canlı yayında gönderilebilir'; end if;
  select coin_price into v_price from public.creator_gifts_catalog
    where id=p_gift_id and is_active=true;
  if v_price is null then raise exception 'Hediye şu anda kullanılamıyor'; end if;
  v_total := v_price::bigint * p_quantity;
  insert into public.coin_wallets(user_id,balance) values(v_sender,0)
    on conflict(user_id) do nothing;
  perform 1 from public.coin_wallets where user_id=v_sender for update;
  update public.coin_wallets set balance=balance-v_total,updated_at=now()
    where user_id=v_sender and balance>=v_total returning balance into v_balance;
  if v_balance is null then raise exception 'Yetersiz jeton'; end if;
  insert into public.creator_gift_events(sender_id,creator_id,gift_id,quantity,coins_spent)
    values(v_sender,p_creator_id,p_gift_id,p_quantity,v_total) returning id into v_event;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,reference_id)
    values(v_sender,-v_total,v_balance,'gift_sent',v_event);
  insert into public.coin_wallets(user_id,balance) values(p_creator_id,0)
    on conflict(user_id) do nothing;
  update public.coin_wallets set balance=balance+v_total,updated_at=now()
    where user_id=p_creator_id returning balance into v_creator_balance;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,reference_id)
    values(p_creator_id,v_total,v_creator_balance,'gift_received',v_event);
  return query select v_event,v_balance,v_total;
end;
$;

revoke all on function public.tikora_send_virtual_gift(uuid,uuid,integer) from public, anon;
grant execute on function public.tikora_send_virtual_gift(uuid,uuid,integer) to authenticated;

commit;
