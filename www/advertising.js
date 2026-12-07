const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY",maximumFractionDigits:2}).format(Number(n||0));
const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export function initTikoraAdvertising(client,{getUser,navigate}={}){
 const screen=$("advertising");
 if(!screen)return;
 document.addEventListener("tikora-open-advertising",()=>{load().catch(error=>{console.error("TIKORA reklam paneli yüklenemedi:",error);status(error?.message||"Reklam paneli yüklenemedi. Tekrar dene.")})});
 screen.addEventListener("click",async e=>{
  const action=e.target.closest("[data-ad-action]"); if(!action)return;
  const id=action.dataset.id, op=action.dataset.adAction, table=action.dataset.table||"ad_campaigns";
  action.disabled=true;
  try{
   if(table==="ad_campaigns"&&op==="submit"){
    const {data:campaign,error:campaignError}=await client.from("ad_campaigns").select("advertiser_id,daily_budget").eq("id",id).single();
    if(campaignError)throw campaignError;
    const {data:ledger,error:ledgerError}=await client.from("ad_wallet_ledger").select("amount").eq("advertiser_id",campaign.advertiser_id).eq("status","posted");
    if(ledgerError)throw ledgerError;
    const balance=(ledger||[]).reduce((sum,row)=>sum+Number(row.amount||0),0);
    if(balance<Number(campaign.daily_budget)){status("Kampanyayı incelemeye göndermek için en az bir günlük bütçe kadar onaylanmış bakiyen olmalı. Ödeme henüz açılmadı.");return;}
   }
   const patch=table==="advertiser_accounts"?{status:op==="activate"?"active":"rejected",updated_at:new Date().toISOString()}:{status:op==="approve"?"approved":op==="reject"?"rejected":op==="pause"?"paused":"pending_review",reviewed_at:new Date().toISOString(),updated_at:new Date().toISOString()};
   const {data,error}=await client.from(table).update(patch).eq("id",id).select("id").maybeSingle();
   if(error)throw error;if(!data)throw new Error("İşlem yapılamadı. Yönetici yetkisini kontrol et.");
   await load();
  }catch(err){status(err.message||"İşlem başarısız oldu");}finally{action.disabled=false;}
 });
 $("adCampaignForm")?.addEventListener("submit",async e=>{
  e.preventDefault(); const user=getUser?.(); if(!user){status("Önce giriş yapmalısın.");return;}
  const form=e.currentTarget, fd=new FormData(form), submit=form.querySelector('[type="submit"]');submit.disabled=true;status("Kampanya kaydediliyor…");
  try{
   const account=await client.from("advertiser_accounts").select("id,status").eq("user_id",user.id).maybeSingle();
   if(account.error)throw account.error;
   if(!account.data){status("Reklam veren hesabın henüz açılmamış. Önce hesap başvurusu oluşturmalısın.");return;}
   if(account.data.status!=="active"){status("Reklam veren hesabın yönetici onayı bekliyor.");return;}
   const payload={advertiser_id:account.data.id,name:fd.get("name"),objective:fd.get("objective"),placement:fd.getAll("placement"),creative_type:fd.get("creative_type"),media_url:fd.get("media_url"),destination_url:fd.get("destination_url"),headline:fd.get("headline"),body:fd.get("body"),daily_budget:Number(fd.get("daily_budget")),total_budget:Number(fd.get("total_budget")),starts_at:new Date(fd.get("starts_at")).toISOString(),ends_at:new Date(fd.get("ends_at")).toISOString(),status:"draft"};
   const {error}=await client.from("ad_campaigns").insert(payload);if(error)throw error;form.reset();status("Taslak kampanya oluşturuldu. Kontrollerden sonra incelemeye gönderebilirsin.");await load();
  }catch(err){status(err.message||"Kampanya kaydedilemedi.");}finally{submit.disabled=false;}
 });
 async function load(){
  const user=getUser?.(); if(!user){screen.querySelector("#adDashboard").innerHTML="<p>Reklam panelini görmek için giriş yap.</p>";return;}
  const dash=$("adDashboard");
  const isAdmin=user.app_metadata?.role==="admin";
  if(isAdmin){
   const [accounts,campaigns]=await Promise.all([
    client.from("advertiser_accounts").select("id,business_name,contact_email,status,created_at").order("created_at",{ascending:false}),
    client.from("ad_campaigns").select("id,name,status,daily_budget,total_budget,headline,created_at").order("created_at",{ascending:false})
   ]);
   if(accounts.error||campaigns.error){status(accounts.error?.message||campaigns.error?.message);return;}
   dash.innerHTML='<h3>Yönetici reklam moderasyonu</h3><h4>İşletme başvuruları</h4>'+(accounts.data?.length?accounts.data.map(a=>'<article class="adCampaign"><div><b>'+esc(a.business_name)+'</b><small>'+esc(a.contact_email||"E-posta yok")+' · '+esc(a.status)+'</small></div>'+(a.status==="pending"?'<span><button data-table="advertiser_accounts" data-ad-action="activate" data-id="'+a.id+'">Onayla</button> <button class="secondary" data-table="advertiser_accounts" data-ad-action="reject" data-id="'+a.id+'">Reddet</button></span>':"")+'</article>').join(""):'<p>Başvuru yok.</p>')+'<h4>Kampanya incelemeleri</h4>'+(campaigns.data?.length?campaigns.data.map(c=>'<article class="adCampaign"><div><b>'+esc(c.name)+'</b><small>'+esc(c.headline)+' · '+esc(c.status)+' · '+money(c.total_budget)+'</small></div>'+(c.status==="pending_review"?'<span><button data-table="ad_campaigns" data-ad-action="approve" data-id="'+c.id+'">Onayla</button> <button class="secondary" data-table="ad_campaigns" data-ad-action="reject" data-id="'+c.id+'">Reddet</button></span>':"")+'</article>').join(""):'<p>Kampanya yok.</p>');
   $("adCampaignForm").hidden=true;return;
  }
  const {data:account,error:ae}=await client.from("advertiser_accounts").select("*").eq("user_id",user.id).maybeSingle();
  if(ae){status(ae.message);return;}
  if(!account){dash.innerHTML='<div class="adNotice"><b>Reklam veren hesabı</b><p>TIKORA üzerinde sponsorlu kampanya oluşturmak için işletme hesabı başvurusu yap.</p><form id="adAccountForm" class="adForm"><label>İşletme adı<input name="business_name" required minlength="2" maxlength="100"></label><label>İletişim e-postası<input name="contact_email" type="email"></label><label>Web sitesi<input name="website_url" type="url" placeholder="https://…"></label><button type="submit">Hesap başvurusu gönder</button></form></div>';
   $("adAccountForm").addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,fd=new FormData(form),button=form.querySelector('[type="submit"]');if(button)button.disabled=true;status("Başvurun gönderiliyor…");try{const {error}=await client.from("advertiser_accounts").insert({user_id:user.id,business_name:String(fd.get("business_name")||"").trim(),contact_email:String(fd.get("contact_email")||"").trim()||null,website_url:String(fd.get("website_url")||"").trim()||null});if(error)throw error;status("Başvurun alındı. Hesabın yönetici onayından sonra etkinleşecek.");await load();}catch(error){console.error("Reklam veren başvurusu gönderilemedi:",error);status("Başvuru gönderilemedi: "+(error?.message||"Bilinmeyen hata"));}finally{if(button)button.disabled=false;}});return;
  }
  const [ledgerResult,packageResult]=await Promise.all([
   client.from("ad_wallet_ledger").select("amount,entry_type,created_at,description").eq("advertiser_id",account.id).eq("status","posted").order("created_at",{ascending:false}).limit(20),
   client.from("ad_credit_packages").select("id,title,credit_amount,price_amount,enabled,google_play_product_id").eq("enabled",true).order("display_order")
  ]);
  if(ledgerResult.error){status(ledgerResult.error.message);return;}
  if(packageResult.error&&packageResult.error.code!=="42P01"){status(packageResult.error.message);return;}
  const ledger=ledgerResult.data||[];
  const balance=ledger.reduce((sum,row)=>sum+Number(row.amount||0),0);
  dash.innerHTML='<div class="adAccountState"><b>'+esc(account.business_name)+'</b><span>Hesap durumu: '+esc(account.status)+'</span></div>'+
   '<section class="adWallet"><h3>Reklam bakiyen</h3><strong>'+money(balance)+'</strong><p>Yalnızca doğrulanmış ödemeler bakiyeye eklenir. Şu anda canlı ödeme kabul edilmiyor.</p><div class="adPackageList">'+
   ((packageResult.data||[]).length?(packageResult.data||[]).map(p=>'<article class="adPackage"><b>'+esc(p.title)+'</b><span>'+money(p.credit_amount)+' reklam kredisi</span><small>'+money(p.price_amount)+' · Google Play ürünü</small><button type="button" disabled>Ödeme henüz açılmadı</button></article>').join(""):'<p>Reklam kredi paketleri Play Console ürünleri ve satın alma doğrulaması tamamlanınca etkinleştirilecek.</p>')+
   '</div></section>'+(ledger.length?'<h3>Son cüzdan hareketleri</h3><div class="adLedgerList">'+ledger.map(row=>'<article class="adLedgerRow"><span>'+esc(row.description||row.entry_type)+'</span><b>'+money(row.amount)+'</b></article>').join("")+'</div>':'<p>Henüz cüzdan hareketi yok.</p>');
  $("adCampaignForm").hidden=account.status!=="active";
  const {data:campaigns,error}=await client.from("ad_campaigns").select("id,name,status,daily_budget,total_budget,spent_amount,created_at").eq("advertiser_id",account.id).order("created_at",{ascending:false});
  if(error){status(error.message);return;}
  dash.insertAdjacentHTML("beforeend",campaigns?.length?'<h3>Kampanyaların</h3><div class="adCampaignList">'+campaigns.map(c=>'<article class="adCampaign"><div><b>'+esc(c.name)+'</b><small>'+esc(c.status)+' · Günlük '+money(c.daily_budget)+' · Toplam '+money(c.total_budget)+' · Harcanan '+money(c.spent_amount||0)+'</small></div>'+(c.status==="draft"||c.status==="rejected"?'<button data-ad-action="submit" data-id="'+c.id+'">İncelemeye gönder</button>':c.status==="approved"?'<button class="secondary" data-ad-action="pause" data-id="'+c.id+'">Durdur</button>':"")+'</article>').join("")+'</div>':'<p>Henüz kampanya yok.</p>');
 }
 window.tikoraLoadAdvertising=()=>load();
 function status(message){const el=$("adStatus");if(el)el.textContent=message;}
}
