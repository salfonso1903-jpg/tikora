// TIKORA Market — isolated marketplace module. Existing social flows remain untouched.
export function initTikoraMarket(client, { getUser, navigate }) {
  if (window.__tikoraMarketInit) return;
  window.__tikoraMarketInit = true;
  const nav = document.getElementById("nav");
  const main = document.getElementById("app");
  if (!nav || !main) return;
  const navButton = document.createElement("button");
  navButton.type = "button";
  navButton.dataset.screen = "market";
  navButton.setAttribute("aria-label", "TIKORA Market");
  navButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h18l-1.5-6h-15Z"/><path d="M5 9v12h14V9M9 21v-7h6v7M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/></svg><small>TIKORA Market</small>';
  nav.appendChild(navButton);
  const screen = document.createElement("section");
  screen.id = "market";
  screen.className = "screen tikoraMarket";
  screen.hidden = true;
  main.appendChild(screen);

  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money = (minor, currency="TRY") => new Intl.NumberFormat("tr-TR",{style:"currency",currency}).format((Number(minor)||0)/100);
  const statusText = {payment_pending:"Ödeme bekliyor",paid:"Ödendi",processing:"Hazırlanıyor",shipped:"Kargoya verildi",delivered:"Teslim edildi",cancelled:"İptal edildi",refunded:"İade edildi"};
  let tab="discover", products=[], cart=[], favorites=new Set(), store=null, busy=false;
  let productsLoadedAt=0, productsPromise=null;
  const userId=()=>getUser()?.id;
  const msg=(text)=>{const el=screen.querySelector("[data-market-status]");if(el)el.textContent=text;else alert(text);};
  const call=async(query)=>{const {data,error}=await query;if(error)throw error;return data;};

  function shell() {
    screen.innerHTML = `
      <div class="marketTop"><div><span class="marketEyebrow">TIKORA ALIŞVERİŞ</span><h2>TIKORA Market</h2><p>Keşfet, mağazanı aç, toplulukla alışveriş yap.</p></div><button type="button" class="marketCartBtn" data-market-tab="cart">🛒 Sepet <b data-cart-count>0</b></button></div>
      <div class="marketTabs">
        <button type="button" data-market-tab="discover" class="active">Keşfet</button>
        <button type="button" data-market-tab="favorites">Favoriler</button>
        <button type="button" data-market-tab="cart">Sepetim</button>
        <button type="button" data-market-tab="seller">Mağazam</button>
        <button type="button" data-market-tab="orders">Siparişler</button>
      </div>
      <div class="marketBody" data-market-body><p class="marketLoading">Market hazırlanıyor…</p></div>
      <p class="marketStatus" data-market-status role="status"></p>
      <p class="marketLegal">TIKORA Market'te bu sürümde sipariş kaydı ve stok takibi bulunur. Çevrimiçi kart tahsilatı ve otomatik kargo entegrasyonu henüz etkin değildir; ödeme yapılmış gibi gösterilmez.</p>`;
    screen.querySelectorAll("[data-market-tab]").forEach(b=>b.addEventListener("click",()=>{tab=b.dataset.marketTab;renderTab().catch(e=>msg(e.message||"Market yüklenemedi"));}));
  }
  async function loadProducts(force=false) {
    if(!force&&productsLoadedAt&&Date.now()-productsLoadedAt<12000)return;
    if(productsPromise)return productsPromise;
    productsPromise=(async()=>{
      const nextProducts=await call(client.from("marketplace_products").select("*,marketplace_stores!marketplace_products_store_id_fkey(store_name)").eq("is_active",true).order("created_at",{ascending:false}).limit(60));
      const ids=nextProducts.map(p=>p.id);
      const [favRows,cartRows]=await Promise.all([
        ids.length?call(client.from("marketplace_favorites").select("product_id").eq("user_id",userId()).in("product_id",ids)):Promise.resolve([]),
        call(client.from("marketplace_cart_items").select("product_id,quantity").eq("user_id",userId()))
      ]);
      products=nextProducts;
      favorites=new Set(favRows.map(x=>x.product_id));
      cart=cartRows;
      productsLoadedAt=Date.now();
      updateCartCount();
    })().finally(()=>{productsPromise=null;});
    return productsPromise;
  }
  function updateCartCount(){const n=cart.reduce((s,x)=>s+Number(x.quantity||0),0);const el=screen.querySelector("[data-cart-count]");if(el)el.textContent=String(n);}
  function productCard(p) {
    const media=p.media_url ? (p.media_type==="video"?`<video src="${esc(p.media_url)}" controls playsinline preload="metadata"></video>`:`<img src="${esc(p.media_url)}" alt="${esc(p.title)}" loading="lazy">`) : '<div class="marketNoMedia">TIKORA</div>';
    return `<article class="marketProduct" data-product-card="${p.id}"><div class="marketProductMedia">${media}</div><div class="marketProductInfo"><small>${esc(p.category)} · ${esc(p.marketplace_stores?.store_name||"TIKORA mağazası")}</small><b>${esc(p.title)}</b><strong>${money(p.price_minor,p.currency)}</strong><span>${p.stock>0?`Stokta ${p.stock} adet`:"Stokta yok"}</span><div class="marketProductActions"><button type="button" data-market-fav="${p.id}" aria-label="Favoriye ekle">${favorites.has(p.id)?"♥":"♡"}</button><button type="button" data-market-add="${p.id}" ${p.stock<1?"disabled":""}>Sepete ekle</button></div></div></article>`;
  }
  async function discover() {
    await loadProducts();
    const cats=["Giyim","Elektronik","Ev ve yaşam","Kozmetik","Hobi","Yiyecek","Diğer"];
    screen.querySelector("[data-market-body]").innerHTML=`
      <div class="marketFilters"><input type="search" data-market-search placeholder="Ürün veya mağaza ara"><select data-market-category><option value="">Tüm kategoriler</option>${cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select><select data-market-sort><option value="new">En yeni</option><option value="low">Fiyat: artan</option><option value="high">Fiyat: azalan</option></select></div>
      <div class="marketGrid" data-market-grid>${products.map(productCard).join("")||'<p class="marketEmpty">Henüz ürün yok. İlk mağazayı sen açabilirsin.</p>'}</div>`;
    const apply=()=>{const q=screen.querySelector("[data-market-search]").value.toLocaleLowerCase("tr");const cat=screen.querySelector("[data-market-category]").value;const sort=screen.querySelector("[data-market-sort]").value;let rows=products.filter(p=>(!cat||p.category===cat)&&(!q||(p.title+" "+p.description+" "+(p.marketplace_stores?.store_name||"")).toLocaleLowerCase("tr").includes(q)));if(sort==="low")rows.sort((a,b)=>a.price_minor-b.price_minor);if(sort==="high")rows.sort((a,b)=>b.price_minor-a.price_minor);screen.querySelector("[data-market-grid]").innerHTML=rows.map(productCard).join("")||'<p class="marketEmpty">Aramana uygun ürün bulunamadı.</p>';bindProductActions();};
    ["input","change"].forEach(evt=>screen.querySelector("[data-market-search]").addEventListener(evt,apply));
    screen.querySelectorAll("[data-market-category],[data-market-sort]").forEach(el=>el.addEventListener("change",apply));
    bindProductActions();
  }
  function bindProductActions(){
    screen.querySelectorAll("[data-market-fav]").forEach(b=>b.onclick=async()=>{try{const id=b.dataset.marketFav;if(favorites.has(id)){await call(client.from("marketplace_favorites").delete().eq("user_id",userId()).eq("product_id",id));favorites.delete(id);}else{await call(client.from("marketplace_favorites").insert({user_id:userId(),product_id:id}));favorites.add(id);}b.textContent=favorites.has(id)?"♥":"♡";}catch(e){msg(e.message||"Favori kaydedilemedi");}});
    screen.querySelectorAll("[data-market-add]").forEach(b=>b.onclick=async()=>{try{const id=b.dataset.marketAdd;const existing=cart.find(x=>x.product_id===id);if(existing){if(existing.quantity>=20)throw new Error("Bir üründen en fazla 20 adet ekleyebilirsin");await call(client.from("marketplace_cart_items").update({quantity:existing.quantity+1,updated_at:new Date().toISOString()}).eq("user_id",userId()).eq("product_id",id));existing.quantity++;}else{await call(client.from("marketplace_cart_items").insert({user_id:userId(),product_id:id,quantity:1}));cart.push({product_id:id,quantity:1});}updateCartCount();msg("Ürün sepete eklendi.");}catch(e){msg(e.message||"Sepete eklenemedi");}});
  }
  async function favoritesView(){
    await loadProducts();const rows=products.filter(p=>favorites.has(p.id));
    screen.querySelector("[data-market-body]").innerHTML=`<h3>Favorilerim</h3><div class="marketGrid">${rows.map(productCard).join("")||'<p class="marketEmpty">Henüz favori ürünün yok.</p>'}</div>`;bindProductActions();
  }
  async function cartView(){
    await loadProducts();const ids=cart.map(x=>x.product_id);const rows=ids.length?await call(client.from("marketplace_products").select("*").in("id",ids)):[];const mapped=cart.map(c=>({...c,product:rows.find(p=>p.id===c.product_id)})).filter(x=>x.product);
    const total=mapped.reduce((s,x)=>s+x.product.price_minor*x.quantity,0);
    screen.querySelector("[data-market-body]").innerHTML=`<h3>Alışveriş sepetim</h3>${mapped.map(x=>`<div class="marketCartRow"><div><b>${esc(x.product.title)}</b><small>${money(x.product.price_minor,x.product.currency)} · Stok: ${x.product.stock}</small></div><input type="number" min="1" max="${Math.min(20,x.product.stock)}" value="${x.quantity}" data-cart-qty="${x.product_id}"><strong>${money(x.product.price_minor*x.quantity,x.product.currency)}</strong><button type="button" data-cart-remove="${x.product_id}">Sil</button></div>`).join("")||'<p class="marketEmpty">Sepetin boş.</p>'}
      <div class="marketCheckout"><b>Toplam: ${money(total)}</b><h3>Teslimat bilgileri</h3><input data-ship-name placeholder="Ad soyad" autocomplete="name"><input data-ship-phone placeholder="Telefon" autocomplete="tel"><textarea data-ship-address placeholder="Açık teslimat adresi" rows="3"></textarea><button type="button" data-market-checkout ${mapped.length?"":"disabled"}>Sipariş oluştur</button><small>Şu an kart tahsilatı yapılmaz. Sipariş ödeme bekliyor durumunda oluşturulur.</small></div>`;
    screen.querySelectorAll("[data-cart-qty]").forEach(input=>input.onchange=async()=>{const q=Math.max(1,Math.min(20,Number(input.value)||1));try{await call(client.from("marketplace_cart_items").update({quantity:q,updated_at:new Date().toISOString()}).eq("user_id",userId()).eq("product_id",input.dataset.cartQty));await cartView();}catch(e){msg(e.message)}});
    screen.querySelectorAll("[data-cart-remove]").forEach(b=>b.onclick=async()=>{try{await call(client.from("marketplace_cart_items").delete().eq("user_id",userId()).eq("product_id",b.dataset.cartRemove));await cartView();}catch(e){msg(e.message)}});
    screen.querySelector("[data-market-checkout]")?.addEventListener("click",async()=>{if(busy)return;busy=true;const btn=screen.querySelector("[data-market-checkout]");btn.disabled=true;try{const payload=mapped.map(x=>({product_id:x.product.id,quantity:x.quantity}));const {data,error}=await client.rpc("marketplace_create_order",{p_items:payload,p_shipping_name:screen.querySelector("[data-ship-name]").value,p_shipping_phone:screen.querySelector("[data-ship-phone]").value,p_shipping_address:screen.querySelector("[data-ship-address]").value});if(error)throw error;await call(client.from("marketplace_cart_items").delete().eq("user_id",userId()));cart=[];updateCartCount();msg("Siparişin oluşturuldu. Kart ödemesi henüz etkin değil; sipariş ödeme bekliyor.");tab="orders";await renderTab();}catch(e){msg(e.message||"Sipariş oluşturulamadı");btn.disabled=false;}finally{busy=false;}});
  }
  async function sellerView(){
    const own=await call(client.from("marketplace_stores").select("*").eq("owner_id",userId()).maybeSingle());store=own;
    const myProducts=await call(client.from("marketplace_products").select("*").eq("seller_id",userId()).order("created_at",{ascending:false}).limit(100));
    const myCoupons=store?await call(client.from("marketplace_coupons").select("*").eq("store_id",store.id).order("created_at",{ascending:false}).limit(30)):[];
    screen.querySelector("[data-market-body]").innerHTML=store?`
      <div class="marketSellerHead"><div><small>MAĞAZAM</small><h3>${esc(store.store_name)}</h3><p>${esc(store.description||"Mağazanı yönet.")}</p><p class="marketSellerContact">E-posta: ${esc(store.contact_email||"—")} · Telefon: ${esc(store.contact_phone||"—")}${store.company_phone?" · Şirket: "+esc(store.company_phone):""}</p></div><span class="marketSellerStatus">${store.status==="active"?"Aktif":"Duraklatıldı"}</span></div>
      <form class="marketForm" data-coupon-form><h3>İndirim kuponu oluştur</h3><input name="code" required minlength="3" maxlength="24" placeholder="Kupon kodu"><input name="discount" type="number" min="1" max="80" required placeholder="İndirim yüzdesi"><button type="submit">Kuponu oluştur</button></form><div class="marketCouponList"><b>Kuponlarım</b>${myCoupons.map(x=>`<span>${esc(x.code)} · %${x.discount_percent} ${x.is_active?"Aktif":"Pasif"}</span>`).join("")||"<small>Henüz kupon yok.</small>"}</div>
      <form class="marketForm" data-product-form><h3>Yeni ürün ekle</h3><input name="title" required minlength="2" maxlength="120" placeholder="Ürün adı"><select name="category"><option>Giyim</option><option>Elektronik</option><option>Ev ve yaşam</option><option>Kozmetik</option><option>Hobi</option><option>Yiyecek</option><option>Diğer</option></select><textarea name="description" maxlength="2000" placeholder="Ürün açıklaması"></textarea><input name="price" type="number" min="0.01" step="0.01" required placeholder="Fiyat (TL)"><input name="stock" type="number" min="0" max="100000" value="1" required placeholder="Stok"><input name="media_file" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" required><small>Fotoğraf/video yükle · En fazla 50 MB</small><select name="media_type"><option value="image">Fotoğraf</option><option value="video">Video</option></select><button type="submit">Ürünü yayınla</button></form>
      <h3>Ürünlerim</h3><div class="marketGrid">${myProducts.map(productCard).join("")||'<p class="marketEmpty">Henüz ürün eklemedin.</p>'}</div>`:`
      <form class="marketForm" data-store-form><h3>Ücretsiz mağazanı aç</h3><p>Ürünlerini TIKORA topluluğuna sun.</p><input name="store_name" required minlength="2" maxlength="60" placeholder="Mağaza adı"><textarea name="description" maxlength="500" placeholder="Mağaza açıklaması"></textarea><label class="marketContactLabel" for="marketContactEmail">E-posta adresi</label><input id="marketContactEmail" name="contact_email" type="email" required maxlength="254" autocomplete="email" placeholder="ornek@mail.com"><label class="marketContactLabel" for="marketContactPhone">Telefon numarası</label><input id="marketContactPhone" name="contact_phone" type="tel" required maxlength="30" autocomplete="tel" placeholder="05xx xxx xx xx"><label class="marketContactLabel" for="marketCompanyPhone">Şirket telefon numarası (varsa)</label><input id="marketCompanyPhone" name="company_phone" type="tel" maxlength="30" placeholder="Şirket telefonu (isteğe bağlı)"><button type="submit">Mağaza oluştur</button></form>`;
    screen.querySelector("[data-store-form]")?.addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget;try{await call(client.from("marketplace_stores").insert({owner_id:userId(),store_name:f.store_name.value.trim(),description:f.description.value.trim(),contact_email:f.contact_email.value.trim(),contact_phone:f.contact_phone.value.trim(),company_phone:f.company_phone.value.trim()||null}));msg("Mağazan oluşturuldu.");await sellerView();}catch(err){msg(err.message||"Mağaza açılamadı");}});
    screen.querySelector("[data-coupon-form]")?.addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget;try{await call(client.from("marketplace_coupons").insert({store_id:store.id,code:f.code.value.trim().toUpperCase(),discount_percent:Number(f.discount.value)}));msg("Kupon oluşturuldu.");await sellerView();}catch(err){msg(err.message||"Kupon oluşturulamadı");}});
    screen.querySelector("[data-product-form]")?.addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget;const price=Math.round(Number(f.price.value)*100);const file=f.media_file.files?.[0];if(!Number.isSafeInteger(price)||price<1){msg("Geçerli bir fiyat gir.");return;}if(!file){msg("Ürün fotoğrafı veya videosu seç.");return;}if(file.size>52428800){msg("Dosya en fazla 50 MB olabilir.");return;}const allowed=["image/jpeg","image/png","image/webp","video/mp4","video/webm"];if(!allowed.includes(file.type)){msg("Bu dosya türü desteklenmiyor.");return;}try{const ext=(file.name.split(".").pop()||"bin").toLowerCase().replace(/[^a-z0-9]/g,"");const path=userId()+"/"+crypto.randomUUID()+"."+ext;const uploaded=await client.storage.from("tikora-market-media").upload(path,file,{contentType:file.type,upsert:false});if(uploaded.error)throw uploaded.error;const media=client.storage.from("tikora-market-media").getPublicUrl(path).data.publicUrl;const result=await client.from("marketplace_products").insert({seller_id:userId(),store_id:store.id,title:f.title.value.trim(),category:f.category.value,description:f.description.value.trim(),price_minor:price,stock:Number(f.stock.value),media_url:media,media_type:file.type.startsWith("video/")?"video":"image"});if(result.error){await client.storage.from("tikora-market-media").remove([path]);throw result.error;}msg("Ürün ve medya yüklendi.");await sellerView();}catch(err){msg(err.message||"Ürün eklenemedi");}});
    bindProductActions();
  }
  async function ordersView(){
    const rows=await call(client.from("marketplace_orders").select("id,status,payment_status,total_minor,currency,created_at,marketplace_order_items(title_snapshot,quantity,unit_price_minor,seller_id)").eq("buyer_id",userId()).order("created_at",{ascending:false}).limit(50));
    const sellerRows=await call(client.from("marketplace_order_items").select("order_id,title_snapshot,quantity,unit_price_minor,created_at").eq("seller_id",userId()).order("created_at",{ascending:false}).limit(50));
    const buyerHtml=rows.map(o=>`<article class="marketOrder"><b>Sipariş #${o.id.slice(0,8)}</b><span>${esc(statusText[o.status]||o.status)} · ${money(o.total_minor,o.currency)}</span><small>${new Date(o.created_at).toLocaleString("tr-TR")}</small><p>${o.marketplace_order_items.map(i=>esc(i.title_snapshot)+" × "+i.quantity).join("<br>")}</p><small>Ödeme: ${o.payment_status==="not_configured"?"Henüz bağlanmadı":esc(o.payment_status)}</small></article>`).join("");
    const sellerHtml=sellerRows.map(x=>`<article class="marketOrder"><b>Satış · ${esc(x.title_snapshot)}</b><span>${x.quantity} adet · ${money(x.unit_price_minor*x.quantity)}</span><small>Sipariş #${x.order_id.slice(0,8)}</small></article>`).join("");
    screen.querySelector("[data-market-body]").innerHTML=`<h3>Alışveriş siparişlerim</h3>${buyerHtml||'<p class="marketEmpty">Henüz siparişin yok.</p>'}<h3>Mağaza satışlarım</h3>${sellerHtml||'<p class="marketEmpty">Henüz satışın yok.</p>'}`;
  }
  async function renderTab(){
    if(!userId()){screen.querySelector("[data-market-body]").innerHTML='<p class="marketEmpty">Market için giriş yapmalısın.</p>';return;}
    screen.querySelectorAll("[data-market-tab]").forEach(b=>b.classList.toggle("active",b.dataset.marketTab===tab));
    const body=screen.querySelector("[data-market-body]");body.innerHTML='<p class="marketLoading">Yükleniyor…</p>';
    if(tab==="discover")await discover();else if(tab==="favorites")await favoritesView();else if(tab==="cart")await cartView();else if(tab==="seller")await sellerView();else await ordersView();
  }
  shell();
  window.addEventListener("tikora-market-open",()=>{renderTab().catch(e=>{console.error("TIKORA Market yüklenemedi:",e);msg(e.message||"Market yüklenemedi");});});
  window.addEventListener("tikora-market-refresh",()=>{if(window.tikoraCurrentScreen==="market")renderTab().catch(e=>msg(e.message));});
}
