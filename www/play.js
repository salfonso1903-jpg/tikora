const esc=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
export function initTikoraPlay(client,options={}){
 const $=id=>document.getElementById(id),root=$("tikoraPlay");
 if(!root)return {load:async()=>{}};
 const state={tab:"home",videos:[],lives:[],profiles:new Map(),loadedAt:0,loading:null,search:"",heroIndex:0,heroTouchStartX:null};
 const getUser=()=>options.getUser?.()||null;
 const empty=text=>"<div class='playEmpty'><span>▶</span><b>"+esc(text)+"</b></div>";
 const userProfile=id=>state.profiles.get(String(id))||{};
 const rightsOf=post=>{const value=post?.tikora_play_rights;return Array.isArray(value)?value[0]||null:value||null};
 const matchesKind=(post,kind)=>{const value=rightsOf(post)?.content_kind||"video";if(kind==="music")return ["music","music_video","podcast"].includes(value);if(kind==="movies")return ["movie","series","trailer"].includes(value);if(kind==="videos"||kind==="shorts")return kind==="shorts"?value==="shorts":["video","other"].includes(value);return value===kind;};
 function cardVideo(post){
  const p=userProfile(post.user_id),name=p.username||"kullanici";
  return "<article class='playVideoCard'><button type='button' class='playVideoThumb' data-play-video='"+esc(post.id)+"'><span class='playVideoGlyph'>"+(post.media_type==="audio"?"♫":"▶")+"</span><span class='playVideoType'>"+(post.media_type==="audio"?"MÜZİK":String(rightsOf(post)?.content_kind||"video").toLocaleUpperCase("tr"))+"</span></button><div class='playVideoMeta'><button type='button' class='playChannelAvatar' data-play-channel='"+esc(post.user_id)+"'>"+(p.avatar_url?"<img loading='lazy' src='"+esc(p.avatar_url)+"' alt=''>":esc(name.slice(0,1).toUpperCase()))+"</button><div class='playVideoText'><b>"+esc(post.caption||"Yeni video")+"</b><small>@"+esc(name)+(p.is_verified?" ✓":"")+"</small></div><button type='button' class='playMore' data-play-video='"+esc(post.id)+"'>⋮</button></div></article>";
 }
 function cardLive(live){
  const p=userProfile(live.user_id),own=String(live.user_id)===String(getUser()?.id);
  return "<article class='playLiveCard'><button type='button' class='playLiveThumb' data-play-live='"+esc(live.id)+"'><span class='playLiveBadge'>● CANLI</span><span class='playLiveSignal'>◉</span></button><div class='playVideoMeta'><div class='playLiveAvatar'>"+(p.avatar_url?"<img loading='lazy' src='"+esc(p.avatar_url)+"' alt=''>":"●")+"</div><div class='playVideoText'><b>"+esc(live.title||"Canlı yayın")+"</b><small>@"+esc(p.username||"yayinci")+"</small></div><button class='playJoinButton' data-play-live='"+esc(live.id)+"'>"+(own?"Yayın":"Katıl")+"</button></div></article>";
 }
 function cardChannel(id){
  const p=userProfile(id),name=p.username||"kanal";
  return "<button class='playChannelCard' type='button' data-play-channel='"+esc(id)+"'><span class='playChannelPortrait'>"+(p.avatar_url?"<img loading='lazy' src='"+esc(p.avatar_url)+"' alt=''>":esc(name.slice(0,1).toUpperCase()))+"</span><b>@"+esc(name)+"</b><small>"+(p.is_verified?"✓ Doğrulanmış kanal":"TIKORA kanalı")+"</small></button>";
 }
 function head(title,action){
  return "<div class='playSectionHead'><h2>"+title+"</h2>"+(action||"")+"</div>";
 }
 function sectionTab(id,label,icon){
  return "<button type='button' class='playTab "+(state.tab===id?"active":"")+"' data-play-tab='"+id+"'><span>"+icon+"</span><small>"+label+"</small></button>";
 }
 function categoryGrid(){
  const rows=[["videos","▣","Videolar","blue"],["shorts","▣","Shorts","cyan"],["live","◉","Canlı Yayın","red"],["music","♫","Müzik & Podcast","purple"],["movies","▧","Filmler & Diziler","orange"],["cartoon","🎨","Çizgi Film","pink"],["documentary","◈","Belgesel","green"],["education","🎓","Eğitim","gold"],["sports","♜","Spor","gold"],["gaming","⌘","Oyun","cyan"]];
  return "<div class='playCategoryGrid'>"+rows.map(x=>"<button type='button' class='playCategory "+x[3]+"' data-play-tab='"+x[0]+"'><span>"+x[1]+"</span><b>"+x[2]+"</b></button>").join("")+"</div>";
 }
 function hero(){
  const slides=[
   {eyebrow:"TIKORA ▶ PLAY",kicker:"İZLE · KEŞFET · PAYLAŞ",title:"Kendi dünyanı keşfet",description:"Videolar, canlı yayınlar ve içerik üreticileri tek yerde.",button:"Videoları keşfet",action:"videos",orb:"▶"},
   {eyebrow:"KENDİ KANALIN",kicker:"ÜRET · PAYLAŞ · BÜYÜ",title:"İçeriğini dünyayla paylaş",description:"Videonu, Shorts'unu, müziğini veya kendi yapımını yayınla.",button:"İçerik yükle",action:"upload",orb:"＋"},
   {eyebrow:"CANLI TOPLULUK",kicker:"CANLI · GERÇEK · BİRLİKTE",title:"Canlı yayınlara katıl",description:"Yayıncıları keşfet, topluluğa katıl ve kendi yayınını aç.",button:"Canlı yayınları gör",action:"live",orb:"●"}
  ];
  return "<section class='playHero' aria-label='TIKORA PLAY tanıtım kaydırıcısı'><div class='playHeroViewport'><div class='playHeroTrack' style='transform:translateX(-"+(state.heroIndex*100)+"%)'>"+slides.map((slide,index)=>"<article class='playHeroSlide' aria-hidden='"+(index!==state.heroIndex)+"'><div class='playHeroGlow'></div><div class='playHeroCopy'><span class='playEyebrow'>"+slide.eyebrow+"</span><small>"+slide.kicker+"</small><h1>"+slide.title+"</h1><p>"+slide.description+"</p><button type='button' data-play-hero-action='"+slide.action+"'>"+slide.button+"</button></div><div class='playHeroOrb'><span>"+slide.orb+"</span></div></article>").join("")+"</div></div><div class='playHeroDots' role='tablist' aria-label='Tanıtım kartları'>"+slides.map((slide,index)=>"<button type='button' data-hero-dot='"+index+"' aria-label='Tanıtım "+(index+1)+"' aria-pressed='"+(index===state.heroIndex)+"' class='"+(index===state.heroIndex?"active":"")+"'></button>").join("")+"</div></section>";
 }
 function setHeroIndex(next){
  state.heroIndex=(next+3)%3;
  const track=root.querySelector(".playHeroTrack");
  if(track)track.style.transform="translateX(-"+(state.heroIndex*100)+"%)";
  root.querySelectorAll("[data-hero-dot]").forEach(dot=>{
   const active=Number(dot.dataset.heroDot)===state.heroIndex;
   dot.classList.toggle("active",active);
   dot.setAttribute("aria-pressed",active?"true":"false");
  });
 }
 function navigateTab(tab,{fromPop=false}={}){
  const allowed=["home","videos","live","music","movies","cartoon","documentary","sports","gaming","shorts","education","channels","kids"];
  if(!allowed.includes(tab))return;
  if(!fromPop&&tab!==state.tab&&window.tikoraCurrentScreen==="tikoraPlay"){
   try{history.pushState({tikoraScreen:"tikoraPlay",tikoraPlayTab:tab},"",location.pathname+location.search+"#play/"+encodeURIComponent(tab));}
   catch(error){console.warn("PLAY gezinme geçmişi kaydedilemedi:",error)}
  }
  state.tab=tab;
  render();
 }
 function filterVideos(){
  const q=state.search.trim().toLocaleLowerCase("tr");
  if(!q)return state.videos;
  return state.videos.filter(p=>String(p.caption||"").toLocaleLowerCase("tr").includes(q)||String(userProfile(p.user_id).username||"").toLocaleLowerCase("tr").includes(q));
 }
 function renderHome(){
  const videos=state.videos.slice(0,6),lives=state.lives.slice(0,4),channels=[...new Set(videos.map(p=>String(p.user_id)))].slice(0,6);
  return hero()+head("🔥 Öne Çıkanlar","<button data-play-tab='videos'>Tümünü gör ›</button>")+"<div class='playHorizontal'>"+(videos.map(cardVideo).join("")||empty("Henüz öne çıkan video yok."))+"</div>"+
   head("🔴 Canlı Yayınlar","<button data-play-tab='live'>Tümünü gör ›</button>")+"<div class='playHorizontal'>"+(lives.map(cardLive).join("")||empty("Şu anda aktif yayın bulunmuyor."))+"</div>"+
   head("▶ Kategoriler")+categoryGrid()+head("✦ İçerik Üreticileri","<button data-play-tab='channels'>Tümünü gör ›</button>")+"<div class='playHorizontal playChannels'>"+(channels.map(cardChannel).join("")||empty("Video paylaşan kanallar burada görünecek."))+"</div>";
 }
 function renderVideos(){
  const rows=filterVideos();
  return "<div class='playPageIntro'><div><span class='playEyebrow'>TIKORA PLAY</span><h1>Videolar</h1><p>Topluluğun videolarını keşfet.</p></div><button type='button' class='playPrimaryAction' data-play-upload>＋ Video yükle</button></div><div class='playSearch'><span>⌕</span><input id='playSearchInput' value='"+esc(state.search)+"' placeholder='Video veya kanal ara'></div><div class='playVideoGrid'>"+(rows.map(cardVideo).join("")||empty("Henüz video yok. İlk videoyu sen paylaş."))+"</div>";
 }
 function renderLive(){
  return "<div class='playPageIntro'><div><span class='playEyebrow'>GERÇEK ZAMANLI</span><h1>Canlı yayınlar</h1><p>Yayınlara katıl veya kendi yayınını başlat.</p></div><button type='button' class='playPrimaryAction' data-play-open-live>＋ Yayın aç</button></div><div class='playVideoGrid playLiveGrid'>"+(state.lives.map(cardLive).join("")||empty("Şu anda aktif canlı yayın yok."))+"</div>";
 }
 function licensedPage(kind){
  const labels={music:["♫","Müzik & Podcast","Müzik, klipler ve podcast yayınları."],movies:["▧","Filmler & Diziler","Bağımsız yapımlar ve yayın izni alınmış film/dizi içerikleri."],cartoon:["🎨","Çizgi Filmler","Animasyon ve çizgi film içerikleri."],documentary:["◈","Belgeseller","Belgesel içerikleri."],sports:["⚽","Spor","Spor videoları."],gaming:["⌘","Oyun","Oyun videoları ve yayınları."],shorts:["▣","Shorts","Kısa ve dikey videolar."],education:["🎓","Eğitim","Eğitim ve öğretici videolar."]};
  const [icon,label,description]=labels[kind]||labels.movies;
  const rows=state.videos.filter(p=>matchesKind(p,kind));
  return "<section class='playKindPage'><div class='playLicensedIcon'>"+icon+"</div><span class='playEyebrow'>TIKORA PLAY</span><h1>"+label+"</h1><p>"+description+"</p><button type='button' class='playPrimaryAction' data-play-upload>＋ İçerik yükle</button></section><div class='playVideoGrid'>"+(rows.map(cardVideo).join("")||empty("Bu kategoride henüz içerik yok. İlk içeriği sen yükle."))+"</div>";
 }
 function renderChannels(){
  const ids=[...new Set(state.videos.map(p=>String(p.user_id)))];
  return "<div class='playPageIntro'><div><span class='playEyebrow'>YAYINCILAR</span><h1>Kanallar</h1><p>TIKORA'da video paylaşan içerik üreticileri.</p></div><button type='button' class='playPrimaryAction' data-play-upload>＋ Video yükle</button></div><div class='playChannelGrid'>"+(ids.map(cardChannel).join("")||empty("Henüz kanal oluşmadı. İlk videoyu yükleyerek kanalını başlat."))+"</div>";
 }
 function render(){
  const tabs=$("playTabs");
  if(tabs)tabs.innerHTML=[sectionTab("home","Ana Sayfa","⌂"),sectionTab("videos","Videolar","▷"),sectionTab("live","Canlı Yayın","◉"),sectionTab("music","Müzik","♫"),sectionTab("movies","Filmler & Diziler","▧"),sectionTab("channels","Kanallar","▣")].join("");
  root.querySelectorAll("#playBottomNav [data-play-tab]").forEach(button=>{
   const active=button.dataset.playTab===state.tab;
   button.classList.toggle("active",active);
   if(active)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
  });
  const content=$("playContent");if(!content)return;
  if(state.tab==="home")content.innerHTML=renderHome();
  else if(state.tab==="videos")content.innerHTML=renderVideos();
  else if(state.tab==="live")content.innerHTML=renderLive();
  else if(["music","movies","cartoon","documentary","sports","gaming","shorts","education"].includes(state.tab))content.innerHTML=licensedPage(state.tab);
  else if(state.tab==="channels")content.innerHTML=renderChannels();
  else content.innerHTML="<div class='playPageIntro'><div><span class='playEyebrow'>TIKORA PLAY</span><h1>"+esc(state.tab==="kids"?"Çocuk":state.tab==="sports"?"Spor":state.tab==="gaming"?"Oyun":"Belgesel")+"</h1><p>Bu kategoriye uygun videolar.</p></div></div><div class='playVideoGrid'>"+(filterVideos().map(cardVideo).join("")||empty("Bu kategoride henüz video yok."))+"</div>";
 }
 async function load(force=false){
  if(!getUser())return;
  if(!force&&state.loadedAt&&Date.now()-state.loadedAt<45000){render();return}
  if(state.loading)return state.loading;
  const content=$("playContent");if(content)content.innerHTML="<div class='playLoading'><span class='playLoadingRing'></span><b>TIKORA PLAY hazırlanıyor…</b></div>";
  state.loading=(async()=>{
   const cutoff=new Date(Date.now()-3*60*60*1000).toISOString();
   const results=await Promise.all([
    client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,display_name,avatar_url,is_verified),tikora_play_rights(content_kind,rights_basis,attribution,license_url,status)").in("media_type",["video","audio"]).order("created_at",{ascending:false}).limit(60),
    client.from("live_streams").select("id,title,stream_url,status,started_at,user_id").eq("status","live").gte("started_at",cutoff).order("started_at",{ascending:false}).limit(20)
   ]);
   const videoResult=results[0],liveResult=results[1];
   state.videos=videoResult.error?[]:(videoResult.data||[]).filter(p=>p.media_url&&!!rightsOf(p)&&rightsOf(p).status==="active"&&options.isVideoVisible?.(p)!==false);
   state.lives=liveResult.error?[]:(liveResult.data||[]);
   state.profiles=new Map();
   for(const post of state.videos){if(post.profiles)state.profiles.set(String(post.user_id),post.profiles);}
   const ids=[...new Set(state.lives.map(x=>String(x.user_id)).filter(id=>id&&!state.profiles.has(id)))];
   if(ids.length){
    const people=await client.from("profiles").select("id,username,display_name,avatar_url,is_verified").in("id",ids);
    (people.data||[]).forEach(person=>state.profiles.set(String(person.id),person));
   }
   if(videoResult.error)console.warn("TIKORA PLAY videoları yüklenemedi:",videoResult.error.message);
   if(liveResult.error)console.warn("TIKORA PLAY canlı yayınları yüklenemedi:",liveResult.error.message);
   state.loadedAt=Date.now();render();
  })().catch(error=>{
   console.error("TIKORA PLAY yüklenemedi:",error);
   if(content)content.innerHTML=empty("İçerikler yüklenemedi. Bağlantını kontrol edip yeniden dene.");
  }).finally(()=>{state.loading=null});
  return state.loading;
 }
 function openVideo(postId){
  const post=state.videos.find(item=>String(item.id)===String(postId));
  if(!post?.media_url)return;
  const p=userProfile(post.user_id),dialog=document.createElement("dialog");dialog.className="playVideoDialog";
  const close=document.createElement("button");close.className="playDialogClose";close.type="button";close.textContent="×";close.setAttribute("aria-label","Kapat");
  const video=document.createElement(post.media_type==="audio"?"audio":"video");video.controls=true;if(post.media_type!=="audio")video.playsInline=true;video.preload="metadata";video.src=post.media_url;
  const title=document.createElement("h2");title.textContent=post.caption||"TIKORA videosu";
  const channel=document.createElement("p");channel.className="playDialogChannel";channel.textContent="@"+(p.username||"kullanici");const rightsInfo=rightsOf(post);if(rightsInfo?.attribution){const credit=document.createElement("p");credit.className="playDialogChannel";credit.textContent="Eser sahibi: "+rightsInfo.attribution;dialog.append(credit)}
  const actions=document.createElement("div");actions.className="playDialogActions";
  const likeButton=document.createElement("button");likeButton.type="button";likeButton.textContent="♡ Beğen";likeButton.dataset.like=String(post.id);likeButton.setAttribute("aria-pressed","false");likeButton.onclick=()=>options.onLike?.(post.id);
  const profileButton=document.createElement("button");profileButton.type="button";profileButton.textContent="Kanalı aç";profileButton.onclick=()=>{dialog.close();options.onOpenProfile?.(post.user_id)};
  const commentButton=document.createElement("button");commentButton.type="button";commentButton.textContent="Yorumlar";commentButton.onclick=()=>options.onComments?.(post.id);
  const reportButton=document.createElement("button");reportButton.type="button";reportButton.textContent="Telif / hak ihlali bildir";reportButton.onclick=async()=>{
  const current=getUser();if(!current?.id){options.onRequireLogin?.();return}
  const choice=window.prompt("Bildirim türü: 1 Telif hakkı, 2 Uygunsuz/cinsel içerik, 3 Şiddet/nefret, 4 Çocuk güvenliği, 5 Yasa dışı faaliyet, 6 Diğer","1");
  if(!choice)return;
  const types={
   "1":{type:"copyright",reason:"Telif hakkı / izinsiz yayın bildirimi"},
   "2":{type:"sexual_content",reason:"Uygunsuz veya cinsel içerik bildirimi"},
   "3":{type:"violence_hate",reason:"Şiddet veya nefret içeriği bildirimi"},
   "4":{type:"child_safety",reason:"Çocuk güvenliği bildirimi"},
   "5":{type:"illegal_activity",reason:"Yasa dışı faaliyet bildirimi"},
   "6":{type:"other",reason:"Diğer içerik bildirimi"}
  };
  const selected=types[choice.trim()];if(!selected){window.alert("Geçerli bir bildirim türü seç.");return}
  const details=window.prompt("Sorunu ve gerekçeni açıkla:");
  if(!details?.trim())return;
  const workTitle=selected.type==="copyright"?(window.prompt("Hak iddia ettiğin eser adı (isteğe bağlı):")||""): "";
  const evidenceInput=selected.type==="copyright"?(window.prompt("Hak sahipliği / izin kanıtı bağlantısı (isteğe bağlı):")||""):"";
  let evidenceUrl=null;
  if(evidenceInput.trim()){
   try{const parsed=new URL(evidenceInput.trim());if(!["http:","https:"].includes(parsed.protocol))throw new Error("bad scheme");evidenceUrl=parsed.href;}
   catch{window.alert("Kanıt bağlantısı https:// veya http:// ile başlamalı.");return}
  }
  const result=await client.from("reports").insert({
   reporter_id:current.id,post_id:post.id,reason:selected.reason,details:details.trim(),
   report_type:selected.type,claimant_email:current.email||null,work_title:workTitle||null,evidence_url:evidenceUrl
  });
  if(result.error){window.alert("Bildirim gönderilemedi: "+result.error.message);return}
  window.alert("Bildirimin alındı ve TIKORA yönetici inceleme kuyruğuna iletildi.");
 };
 actions.append(likeButton,profileButton,commentButton,reportButton);dialog.append(close,video,title,channel,actions);document.body.append(dialog);
  close.onclick=()=>dialog.close();dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close()});
  dialog.addEventListener("close",()=>{video.pause();video.removeAttribute("src");dialog.remove()});
  dialog.showModal();video.play().catch(()=>{});
 }
 root.addEventListener("click",event=>{
  const tab=event.target.closest("[data-play-tab]");
  if(tab){navigateTab(tab.dataset.playTab);return}
  const heroDot=event.target.closest("[data-hero-dot]");
  if(heroDot){setHeroIndex(Number(heroDot.dataset.heroDot));return}
  const video=event.target.closest("[data-play-video]");
  if(video){openVideo(video.dataset.playVideo);return}
  const live=event.target.closest("[data-play-live]");
  if(live){const row=state.lives.find(item=>String(item.id)===String(live.dataset.playLive));if(row&&String(row.user_id)===String(getUser()?.id))options.onOpenLive?.();else options.onJoinLive?.(live.dataset.playLive);return}
  const channel=event.target.closest("[data-play-channel]");
  if(channel){options.onOpenProfile?.(channel.dataset.playChannel);return}
  if(event.target.closest("[data-play-upload]")){options.onUpload?.();return}
  if(event.target.closest("[data-play-open-live]")){options.onOpenLive?.();return}
  const hero=event.target.closest("[data-play-hero-action]");
  if(hero){
   const action=hero.dataset.playHeroAction;
   if(action==="upload"){options.onUpload?.();return}
   navigateTab(action);
  }
 });
 let heroTouchStartX=null;
 root.addEventListener("touchstart",event=>{
  if(!event.target.closest(".playHeroViewport"))return;
  heroTouchStartX=event.changedTouches?.[0]?.clientX??null;
 },{passive:true});
 root.addEventListener("touchend",event=>{
  if(heroTouchStartX===null||!event.target.closest(".playHeroViewport")){heroTouchStartX=null;return}
  const end=event.changedTouches?.[0]?.clientX??heroTouchStartX;
  const distance=end-heroTouchStartX;heroTouchStartX=null;
  if(Math.abs(distance)>35)setHeroIndex(state.heroIndex+(distance<0?1:-1));
 },{passive:true});
 root.addEventListener("keydown",event=>{
  if(!event.target.closest(".playHeroViewport"))return;
  if(event.key==="ArrowRight"){event.preventDefault();setHeroIndex(state.heroIndex+1)}
  if(event.key==="ArrowLeft"){event.preventDefault();setHeroIndex(state.heroIndex-1)}
 });
 root.addEventListener("input",event=>{
  if(event.target.id==="playSearchInput"){
   state.search=event.target.value;
   // Update only the results grid. Re-rendering the whole PLAY page on every
   // keystroke recreated the input and every video card, causing avoidable
   // layout work and focus/caret jumps on slower Android devices.
   const grid=root.querySelector(".playVideoGrid");
   if(grid&&state.tab==="videos"){
    const rows=filterVideos();
    grid.innerHTML=rows.map(cardVideo).join("")||empty("Henüz video yok. İlk videoyu sen paylaş.");
   }
  }
 });
 $("tikoraPlayBack")?.addEventListener("click",()=>{if(history.state?.tikoraScreen==="tikoraPlay"&&!history.state?.tikoraRoot){history.back();return}options.onBack?.()});
 $("tikoraPlayReturnHome")?.addEventListener("click",()=>options.onReturnToTikoraHome?.());
 $("playRefresh")?.addEventListener("click",()=>load(true));
 return {load,refresh:()=>load(true),setTab(tab,opts={}){navigateTab(tab,{fromPop:!!opts.fromPop})},getState:()=>({...state})};
}