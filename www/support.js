/* TIKORA Support Center - isolated module */
(() => {
  const cfg = window.TIKORA_CONFIG || {};
  if (!window.supabase || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
  const db = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const ADMIN_EMAIL = "07alfonso15@gmail.com";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const statusText = s => ({open:"Yeni",reviewing:"İnceleniyor",resolved:"Çözüldü"}[s] || s);
  let dialog;
  async function openSupport() {
    const {data:{session}} = await db.auth.getSession();
    if (!session?.user) { alert("Destek talebi göndermek için önce giriş yap."); return; }
    if (dialog) dialog.remove();
    const admin = (session.user.email || "").toLowerCase() === ADMIN_EMAIL;
    dialog = document.createElement("dialog");
    dialog.className = "tkSupportDialog";
    dialog.innerHTML = `
      <div class="tkSupportHead"><h2>Yardım ve destek</h2><button type="button" data-close aria-label="Kapat">×</button></div>
      <div class="tkSupportTabs"><button type="button" data-tab="new">Talep oluştur</button><button type="button" data-tab="mine">Taleplerim</button>${admin?'<button type="button" data-tab="admin">Yönetici gelen kutusu</button>':""}</div>
      <section data-pane="new"><form id="tkSupportForm">
        <label>Konu<select name="category"><option>Genel destek</option><option>Hesap ve giriş</option><option>Şikâyet</option><option>Güvenlik</option><option>Teknik sorun</option></select></label>
        <label>Başlık<input name="subject" minlength="3" maxlength="120" required placeholder="Sorunu kısaca yaz"></label>
        <label>Açıklama<textarea name="message" minlength="10" maxlength="5000" required rows="5" placeholder="Ne olduğunu anlat..."></textarea></label>
        <button class="tkSupportSubmit" type="submit">Destek talebi gönder</button><p class="tkSupportHint">Talebin hesabına kaydedilir. Yanıt ve durumunu bu ekrandan takip edebilirsin.</p>
      </form></section>
      <section data-pane="mine" hidden><div id="tkMyTickets">Yükleniyor…</div></section>
      ${admin?'<section data-pane="admin" hidden><div id="tkAdminTickets">Yükleniyor…</div></section>':""}
    `;
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector("[data-close]").onclick=()=>dialog.close();
    dialog.addEventListener("close",()=>{dialog.remove();dialog=null;});
    dialog.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
    dialog.querySelector("#tkSupportForm").onsubmit=submitTicket;
    switchTab("new");
  }
  function switchTab(tab) {
    dialog.querySelectorAll("[data-pane]").forEach(p=>p.hidden=p.dataset.pane!==tab);
    dialog.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
    if(tab==="mine") loadMine();
    if(tab==="admin") loadAdmin();
  }
  async function submitTicket(e) {
    e.preventDefault();
    const f=e.currentTarget, b=f.querySelector("button[type=submit]");
    const values=Object.fromEntries(new FormData(f).entries());
    const {data:{user},error:authError}=await db.auth.getUser();
    if(authError||!user){alert("Oturumun sona ermiş. Yeniden giriş yap.");return;}
    b.disabled=true;b.textContent="Gönderiliyor…";
    const {data:ticket,error}=await db.from("support_tickets").insert({user_id:user.id,category:values.category,subject:values.subject.trim(),message:values.message.trim()}).select("id").single();
    b.disabled=false;b.textContent="Destek talebi gönder";
    if(error){alert("Talep kaydedilemedi. Supabase destek SQL dosyasının çalıştırıldığından emin ol. Hata: "+error.message);return;}
    f.reset();
    let automationMessage="Talebin kaydedildi. Otomatik yanıt servisi henüz etkin değil; ekibimiz talebini gelen kutusunda görebilir.";
    try {
      const {data:result,error:fnError}=await db.functions.invoke("support-ticket",{body:{ticketId:ticket.id}});
      if(!fnError&&result?.ok) automationMessage=result.emailSent
        ?"Talebin kaydedildi. Otomatik ilk yanıt hazırlandı ve yöneticiye e-posta bildirimi gönderildi."
        :"Talebin kaydedildi ve otomatik ilk yanıt hazırlandı. E-posta bildirimi için servis ayarı gerekiyor.";
    } catch(e) { console.warn("Destek otomasyonu henüz etkin değil:",e); }
    alert(automationMessage);switchTab("mine");
  }
  async function loadMine() {
    const box=dialog.querySelector("#tkMyTickets");box.textContent="Yükleniyor…";
    const {data,error}=await db.from("support_tickets").select("id,category,subject,message,status,auto_reply,created_at,updated_at").order("created_at",{ascending:false}).limit(50);
    if(error){box.textContent="Talepler yüklenemedi: "+error.message;return;}
    box.innerHTML=(data||[]).map(t=>`<article class="tkTicket"><div><b>${esc(t.subject)}</b><span class="tkStatus">${statusText(t.status)}</span></div><small>${esc(t.category)} · ${new Date(t.created_at).toLocaleString("tr-TR")}</small><p>${esc(t.message)}</p>${t.auto_reply?`<blockquote>${esc(t.auto_reply)}</blockquote>`:""}</article>`).join("")||"<p>Henüz destek talebin yok.</p>";
  }
  async function loadAdmin() {
    const box=dialog.querySelector("#tkAdminTickets");box.textContent="Yükleniyor…";
    const {data,error}=await db.from("support_tickets").select("id,user_id,category,subject,message,status,created_at").order("created_at",{ascending:false}).limit(100);
    if(error){box.textContent="Yönetici kayıtları yüklenemedi: "+error.message;return;}
    box.innerHTML=(data||[]).map(t=>`<article class="tkTicket" data-ticket="${t.id}"><div><b>${esc(t.subject)}</b><span class="tkStatus">${statusText(t.status)}</span></div><small>${esc(t.category)} · ${new Date(t.created_at).toLocaleString("tr-TR")} · Kullanıcı: ${esc(t.user_id)}</small><p>${esc(t.message)}</p><label>Durum<select data-status><option value="open" ${t.status==="open"?"selected":""}>Yeni</option><option value="reviewing" ${t.status==="reviewing"?"selected":""}>İnceleniyor</option><option value="resolved" ${t.status==="resolved"?"selected":""}>Çözüldü</option></select></label><button type="button" data-save>Durumu kaydet</button></article>`).join("")||"<p>Henüz destek talebi yok.</p>";
    box.querySelectorAll("[data-save]").forEach(b=>b.onclick=async()=>{const card=b.closest("[data-ticket]"),status=card.querySelector("[data-status]").value;const {error}=await db.from("support_tickets").update({status,updated_at:new Date().toISOString()}).eq("id",card.dataset.ticket);if(error){alert("Durum güncellenemedi: "+error.message);return;}alert("Talep durumu güncellendi.");loadAdmin();});
  }
  window.TikoraSupport={open:openSupport};
})();