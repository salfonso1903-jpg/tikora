export function initTikoraGiftSystem({client,getUser,getLiveRecord,getProfile,toast,sendLiveMessage}){
  let catalogCache=null,modal=null,activeMode="wallet",busy=false;
  const money=n=>new Intl.NumberFormat("tr-TR").format(Number(n)||0);
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
  const style=document.createElement("style");
  style.textContent=`
  .tikoraCoinWalletButton{width:100%;margin-top:8px;border:1px solid rgba(105,87,255,.35)!important;border-radius:14px!important;padding:13px 15px!important;background:linear-gradient(110deg,rgba(64,197,255,.13),rgba(145,89,255,.15))!important;color:var(--text,#17172a)!important;font-weight:800!important;text-align:left}
  .tikoraGiftOverlay{position:fixed;inset:0;z-index:100000;background:rgba(5,8,20,.72);display:flex;align-items:flex-end;justify-content:center;padding:12px}
  .tikoraGiftModal{width:min(100%,560px);max-height:min(88dvh,760px);overflow:auto;background:var(--card,#fff);color:var(--text,#17172a);border:1px solid rgba(130,130,180,.22);border-radius:24px 24px 18px 18px;padding:18px;box-shadow:0 20px 70px rgba(0,0,0,.35)}
  .tikoraGiftHead{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
  .tikoraGiftHead h2{font-size:19px;margin:0}
  .tikoraGiftClose{border:0;background:rgba(130,130,160,.15);color:inherit;border-radius:50%;width:36px;height:36px;font-size:22px}
  .tikoraCoinBalance{border-radius:18px;padding:17px;background:linear-gradient(125deg,#142b5c,#6637a8);color:white;margin-bottom:14px}
  .tikoraCoinBalance small{display:block;opacity:.8;font-size:12px}
  .tikoraCoinBalance strong{display:block;font-size:30px;margin-top:3px}
  .tikoraGiftActions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
  .tikoraGiftAction{border:0;border-radius:12px;padding:11px 14px;background:#2469db;color:#fff;font-weight:750}
  .tikoraGiftAction:disabled{opacity:.5}
  .tikoraGiftGrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
  .tikoraGiftCard{border:1px solid rgba(130,130,160,.24);background:rgba(130,130,160,.07);color:inherit;border-radius:16px;padding:11px 6px;min-width:0;text-align:center}
  .tikoraGiftIcon{font-size:32px;display:block;line-height:1.3}
  .tikoraGiftName{display:block;font-size:12px;font-weight:800;margin:4px 0;overflow-wrap:anywhere}
  .tikoraGiftPrice{display:block;font-size:11px;opacity:.8}
  .tikoraGiftNote{font-size:12px;opacity:.75;line-height:1.5;margin:10px 0}
  .tikoraGiftLedger{display:grid;gap:8px;margin-top:14px}
  .tikoraGiftLedgerRow{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid rgba(130,130,160,.16);font-size:13px}
  .tikoraGiftEmpty{padding:22px 10px;text-align:center;opacity:.72;font-size:13px}
  @media(min-width:600px){.tikoraGiftOverlay{align-items:center}.tikoraGiftModal{border-radius:24px}}
  `;
  document.head.appendChild(style);
  function ensureModal(){
    if(modal?.isConnected)return modal;
    modal=el("div","tikoraGiftOverlay");modal.hidden=true;
    const panel=el("section","tikoraGiftModal");panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","tikoraGiftTitle");
    const head=el("div","tikoraGiftHead");const title=el("h2","","Jeton Cüzdanım");title.id="tikoraGiftTitle";
    const close=el("button","tikoraGiftClose","×");close.type="button";close.setAttribute("aria-label","Kapat");close.addEventListener("click",()=>closeModal());
    head.append(title,close);panel.append(head);
    const body=el("div");body.id="tikoraGiftBody";panel.append(body);modal.append(panel);
    modal.addEventListener("click",e=>{if(e.target===modal)closeModal()});
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&modal&&!modal.hidden)closeModal()});
    document.body.append(modal);return modal;
  }
  function closeModal(){if(modal)modal.hidden=true;document.body.style.overflow=""}
  function showModal(mode){activeMode=mode;const m=ensureModal();m.hidden=false;document.body.style.overflow="hidden";render(mode)}
  async function loadBalance(){
    const user=getUser();if(!user?.id)throw new Error("Jeton cüzdanını görmek için giriş yapmalısın.");
    const {data,error}=await client.from("coin_wallets").select("balance").eq("user_id",user.id).maybeSingle();
    if(error)throw error;return Number(data?.balance||0);
  }
  async function loadCatalog(){
    if(catalogCache)return catalogCache;
    const {data,error}=await client.from("creator_gifts_catalog").select("id,code,title,coin_price,icon,description").eq("is_active",true).order("sort_order",{ascending:true});
    if(error)throw error;catalogCache=data||[];return catalogCache;
  }
  function renderBalanceCard(balance){
    const card=el("div","tikoraCoinBalance");card.append(el("small","","KULLANILABİLİR TIKORA JETONU"));card.append(el("strong","",money(balance)+" ✦"));return card;
  }
  async function render(mode){
    const body=document.getElementById("tikoraGiftBody");if(!body)return;
    body.replaceChildren();const user=getUser();
    if(!user?.id){body.append(el("p","tikoraGiftEmpty","Cüzdanı kullanmak için hesabına giriş yap."));return}
    body.append(el("p","tikoraGiftNote","TIKORA jetonları uygulama içi sanal bakiyedir; nakit para değildir ve nakde çevrilemez."));
    const loading=el("p","tikoraGiftEmpty","Cüzdan yükleniyor…");body.append(loading);
    try{
      const balance=await loadBalance();loading.remove();body.prepend(renderBalanceCard(balance));
      const actions=el("div","tikoraGiftActions");
      if(mode==="wallet"){
        const buy=el("button","tikoraGiftAction","Jeton Satın Al");buy.type="button";
        buy.addEventListener("click",()=>render("purchase"));actions.append(buy);
        const earnings=el("button","tikoraGiftAction","Yayıncı Kazancım");earnings.type="button";
        earnings.addEventListener("click",()=>render("earnings"));actions.append(earnings);
      }
      const daily=el("button","tikoraGiftAction","Günlük 10 jetonunu al");daily.type="button";
      daily.addEventListener("click",async()=>{if(busy)return;busy=true;daily.disabled=true;try{const {data,error}=await client.rpc("tikora_claim_daily_coins");if(error)throw error;const result=Array.isArray(data)?data[0]:data;if(result?.already_claimed)toast("Bugünkü jeton ödülünü zaten aldın.");else toast("10 jeton cüzdanına eklendi!");await render("wallet")}catch(e){toast(e.message||"Günlük ödül alınamadı")}finally{busy=false}});
      actions.append(daily);
      const refresh=el("button","tikoraGiftAction","Yenile");refresh.type="button";refresh.addEventListener("click",()=>render(mode));actions.append(refresh);body.append(actions);
      if(mode==="purchase"){
        body.append(el("h3","","TIKORA Jeton Paketleri"));
        body.append(el("p","tikoraGiftNote","Jeton paketleri Google Play ödeme ürünleri ve sunucu taraflı satın alma doğrulaması tamamlandığında burada açılacak. Şu anda satın alma başlatılmaz ve hesabından ücret alınmaz."));
        const status=el("div","tikoraCoinBalance");status.append(el("small","","SATIN ALMA DURUMU"),el("strong","","Henüz etkin değil"));body.append(status);
        const back=el("button","tikoraGiftAction","Cüzdana dön");back.type="button";back.addEventListener("click",()=>render("wallet"));body.append(back);
      }else if(mode==="earnings"){
        body.append(el("h3","","Yayıncı kazanç cüzdanı"));
        const {data:cash,error:cashError}=await client.from("creator_cash_wallets").select("available_try,reserved_try,lifetime_earned_try,lifetime_paid_try").eq("user_id",user.id).maybeSingle();
        if(cashError)throw cashError;
        const available=Number(cash?.available_try||0),reserved=Number(cash?.reserved_try||0);
        const cashCard=el("div","tikoraCoinBalance");cashCard.append(el("small","","ÇEKİLEBİLİR TL BAKİYESİ"));
        cashCard.append(el("strong","",new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY"}).format(available)));body.append(cashCard);
        const stats=el("div","tikoraGiftLedger");
        for(const [label,value] of [["Bekleyen çekim",reserved],["Toplam kazanılan",Number(cash?.lifetime_earned_try||0)],["Toplam ödenen",Number(cash?.lifetime_paid_try||0)]]){
          const row=el("div","tikoraGiftLedgerRow");row.append(el("span","",label),el("b","",new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY"}).format(value)));stats.append(row);
        }body.append(stats);
        const heading=el("h3","","Banka hesabım");body.append(heading);
        const {data:methods,error:methodError}=await client.from("creator_payout_methods").select("id,account_holder,iban").eq("user_id",user.id).eq("is_default",true).limit(1);
        if(methodError)throw methodError;
        const holder=el("input");holder.type="text";holder.autocomplete="name";holder.placeholder="Hesap sahibi adı soyadı";holder.maxLength=120;holder.value=methods?.[0]?.account_holder||"";
        const iban=el("input");iban.type="text";iban.autocomplete="off";iban.placeholder="TR ile başlayan 26 haneli IBAN";iban.maxLength=34;iban.value=methods?.[0]?.iban||"";
        const save=el("button","tikoraGiftAction","IBAN bilgilerimi kaydet");save.type="button";
        save.addEventListener("click",async()=>{if(busy)return;busy=true;save.disabled=true;try{const {error}=await client.rpc("tikora_save_payout_iban",{p_account_holder:holder.value,p_iban:iban.value});if(error)throw error;toast("Banka hesabın kaydedildi")}catch(e){toast(e.message||"IBAN kaydedilemedi")}finally{busy=false;save.disabled=false}});
        body.append(holder,iban,save);
        const amount=el("input");amount.type="number";amount.min="500";amount.step="0.01";amount.inputMode="decimal";amount.placeholder="Çekmek istediğin tutar (en az 500 TL)";
        const request=el("button","tikoraGiftAction","Para çekme talebi oluştur");request.type="button";
        request.addEventListener("click",async()=>{if(busy)return;busy=true;request.disabled=true;try{const {error}=await client.rpc("tikora_request_withdrawal",{p_amount_try:Number(amount.value)});if(error)throw error;toast("Çekim talebin alındı");await render("earnings")}catch(e){toast(e.message||"Çekim talebi oluşturulamadı")}finally{busy=false;request.disabled=false}});
        body.append(el("h3","","Para çekme"),amount,request);
        const {data:requests,error:requestError}=await client.from("creator_withdrawal_requests").select("amount_try,status,requested_at").eq("user_id",user.id).order("requested_at",{ascending:false}).limit(10);
        if(requestError)throw requestError;
        body.append(el("h3","","Çekim geçmişim"));
        const history=el("div","tikoraGiftLedger");
        for(const item of requests||[]){const row=el("div","tikoraGiftLedgerRow");row.append(el("span","",({pending:"Bekliyor",processing:"İşleniyor",paid:"Ödendi",rejected:"Reddedildi",failed:"Başarısız"})[item.status]||item.status),el("b","",new Intl.NumberFormat("tr-TR",{style:"currency",currency:"TRY"}).format(Number(item.amount_try))));history.append(row)}
        if(!requests?.length)history.append(el("p","tikoraGiftEmpty","Henüz çekim talebin yok."));body.append(history);
        body.append(el("p","tikoraGiftNote","Minimum çekim 500 TL'dir. Jeton/TL dönüşüm kuru ve ödeme sağlayıcısı etkinleştirilmeden gerçek para kazancı oluşturulmaz veya ödeme yapılmaz."));
      }else if(mode==="gift"){
        const live=getLiveRecord();
        if(!live?.user_id||live.user_id===user.id){body.append(el("p","tikoraGiftEmpty","Hediye göndermek için başka bir kullanıcının canlı yayınına katılmalısın."));return}
        const grid=el("div","tikoraGiftGrid");body.append(el("h3","","TIKORA'ya özel hediyeler"));
        const catalog=await loadCatalog();
        if(!catalog.length){body.append(el("p","tikoraGiftEmpty","Hediye kataloğu henüz etkinleştirilmedi."));return}
        for(const gift of catalog){
          const button=el("button","tikoraGiftCard");button.type="button";
          button.append(el("span","tikoraGiftIcon",gift.icon||"🎁"),el("span","tikoraGiftName",gift.title),el("span","tikoraGiftPrice",money(gift.coin_price)+" jeton"));
          button.addEventListener("click",async()=>{
            if(busy)return;busy=true;button.disabled=true;
            try{
              const {data,error}=await client.rpc("tikora_send_virtual_gift",{p_creator_id:live.user_id,p_gift_id:gift.id,p_quantity:1});
              if(error)throw error;
              const result=Array.isArray(data)?data[0]:data;
              const fresh=Number(result?.new_balance??(balance-Number(gift.coin_price)));
              try{sendLiveMessage?.("🎁 "+(getProfile()?.display_name||getProfile()?.username||"Bir kullanıcı")+" sana "+gift.title+" gönderdi!")}catch{}
              toast(gift.title+" gönderildi · "+money(gift.coin_price)+" jeton harcandı");
              await render("gift");
            }catch(e){toast(e.message||"Hediye gönderilemedi");button.disabled=false}
            finally{busy=false}
          });grid.append(button);
        }
        body.append(grid);
      }else{
        body.append(el("h3","","Son jeton hareketleri"));
        const {data:ledger,error}=await client.from("coin_ledger").select("delta,event_type,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(10);
        if(error)throw error;
        const list=el("div","tikoraGiftLedger");
        for(const item of ledger||[]){
          const row=el("div","tikoraGiftLedgerRow");
          const label=({daily_reward:"Günlük jeton ödülü",gift_sent:"Gönderilen hediye",gift_received:"Alınan hediye",admin_adjustment:"Bakiye düzenlemesi"})[item.event_type]||"Jeton hareketi";
          row.append(el("span","",label),el("b","",(item.delta>0?"+":"")+money(item.delta)+" ✦"));list.append(row);
        }
        if(!ledger?.length)list.append(el("p","tikoraGiftEmpty","Henüz jeton hareketin yok."));body.append(list);
        body.append(el("p","tikoraGiftNote","Jeton satın alma, Google Play ödeme ve sunucu doğrulaması etkinleştirildikten sonra açılacak. Şu anda bu ekrandan ücret alınmaz."));
      }
    }catch(e){loading.remove();body.append(el("p","tikoraGiftEmpty","Cüzdan verisi alınamadı: "+(e.message||"Bağlantını kontrol et.")))}
  }
  function mountWalletButton(){
    const tools=document.getElementById("accountTools");if(!tools||document.getElementById("coinWalletBtn"))return;
    const button=el("button","tikoraCoinWalletButton","✦　Jeton Cüzdanım");button.id="coinWalletBtn";button.type="button";button.addEventListener("click",()=>showModal("wallet"));tools.append(button);
  }
  function openGiftTray(){showModal("gift")}
  mountWalletButton();
  return {openWallet:()=>showModal("wallet"),openGiftTray,refreshWallet:()=>render("wallet")};
}
