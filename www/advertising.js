const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY",maximumFractionDigits:2}).format(Number(n||0));
const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export function initTikoraAdvertising(client,{getUser,navigate}={}){
 const btn=$("advertiserPanelBtn"), screen=$("advertising");
 if(!btn||!screen)return;
 btn.addEventListener("click",()=>{navigate?.("advertising");load();});
 screen.addEventListener("click",async e=>{
  const action=e.target.closest("[data-ad-action]"); if(!action)return;
  const id=action.dataset.id, op=action.dataset.adAction, table=action.dataset.table||"ad_campaigns";
  action.disabled=true;
  try{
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
   $("adAccountForm").addEventListener("submit",async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);const {error}=await client.from("advertiser_accounts").insert({user_id:user.id,business_name:fd.get("business_name"),contact_email:fd.get("contact_email")||null,website_url:fd.get("website_url")||null});status(error?error.message:"Başvurun alındı. Hesap yönetici onayından sonra aktif olacak.");if(!error)load();});return;
  }
  dash.innerHTML='<div class="adAccountState"><b>'+esc(account.business_name)+'</b><span>Hesap durumu: '+esc(account.status)+'</span></div>';
  $("adCampaignForm").hidden=account.status!=="active";
  const {data:campaigns,error}=await client.from("ad_campaigns").select("id,name,status,daily_budget,total_budget,created_at").eq("advertiser_id",account.id).order("created_at",{ascending:false});
  if(error){status(error.message);return;}
  dash.insertAdjacentHTML("beforeend",campaigns?.length?'<h3>Kampanyaların</h3><div class="adCampaignList">'+campaigns.map(c=>'<article class="adCampaign"><div><b>'+esc(c.name)+'</b><small>'+esc(c.status)+' · Günlük '+money(c.daily_budget)+' · Toplam '+money(c.total_budget)+'</small></div>'+(c.status==="draft"||c.status==="rejected"?'<button data-ad-action="submit" data-id="'+c.id+'">İncelemeye gönder</button>':c.status==="approved"?'<button class="secondary" data-ad-action="pause" data-id="'+c.id+'">Durdur</button>':"")+'</article>').join("")+'</div>':'<p>Henüz kampanya yok.</p>');
 }
 function status(message){const el=$("adStatus");if(el)el.textContent=message;}
 load();
}
