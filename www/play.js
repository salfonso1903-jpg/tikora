const esc=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
export function initTikoraPlay(client,options={}){
 const $=id=>document.getElementById(id),root=$("tikoraPlay");
 if(!root)return {load:async()=>{}};
 const state={tab:"home",videos:[],lives:[],profiles:new Map(),loadedAt:0,loading:null,search:""};
 const getUser=()=>options.getUser?.()||null;
 const empty=text=>"<div class='playEmpty'><span>▶</span><b>"+esc(text)+"</b></div>";
 const userProfile=id=>state.profiles.get(String(id))||{};
 function cardVideo(post){
  const p=userProfile(post.user_id),name=p.username||"kullanici";
  return "<article class='playVideoCard'><button type='button' class='playVideoThumb' data-play-video='"+esc(post.id)+"'><span class='playVideoGlyph'>▶</span><span class='playVideoType'>VIDEO</span></button><div class='playVideoMeta'><button type='button' class='playChannelAvatar' data-play-channel='"+esc(post.user_id)+"'>"+(p.avatar_url?"<img loading='lazy' src='"+esc(p.avatar_url)+"' alt=''>":esc(name.slice(0,1).toUpperCase()))+"</button><div class='playVideoText'><b>"+esc(post.caption||"Yeni video")+"</b><small>@"+esc(name)+(p.is_verified?" ✓":"")+"</small></div><button type='button' class='playMore' data-play-video='"+esc(post.id)+"'>⋮</button></div></article>";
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
  const rows=[["videos","▣","Videolar","blue"],["live","◉","Canlı Yayın","red"],["music","♫","Müzik","purple"],["movies","▧","Filmler & Diziler","orange"],["documentary","◈","Belgesel","green"],["sports","♜","Spor","gold"],["gaming","⌘","Oyun","cyan"],["kids","☺","Çocuk","pink"]];
  return "<div class='playCategoryGrid'>"+rows.map(x=>"<button type='button' class='playCategory "+x[3]+"' data-play-tab='"+x[0]+"'><span>"+x[1]+"</span><b>"+x[2]+"</b></button>").join("")+"</div>";
 }
 function hero(){
  const p=state.videos[0],title=p?"Sıradaki video seni bekliyor":"Kendi dünyanı keşfet";
  return "<section class='playHero'><div class='playHeroGlow'></div><div class='playHeroCopy'><span class='playEyebrow'>TIKORA <b>▶ PLAY</b></span><small>İZLE · KEŞFET · PAYLAŞ</small><h1>"+title+"</h1><p>"+(p?esc(p.caption||"TIKORA topluluğundan yeni video"):"Videolar, canlı yayınlar ve içerik üreticileri tek yerde.")+"</p><button type='button' data-play-hero-action='"+(p?"video":"videos")+"'>"+(p?"▶ Şimdi izle":"Videoları keşfet")+"</button></div><div class='playHeroOrb'><span>▶</span></div><div class='playHeroDots'><i></i><i></i><i></i></div></section>";
 }
 function filterVideos(){
  const q=state.search.trim().toLocaleLowerCase("tr");
  const categoryTags={documentary:["#belgesel"],sports:["#spor"],gaming:["#oyun"],kids:["#çocuk","#cocuk"]};
  let rows=state.videos;
  const tags=categoryTags[state.tab];
  if(tags)rows=rows.filter(post=>{const caption=String(post.caption||"").toLocaleLowerCase("tr");return tags.some(tag=>caption.includes(tag))});
  if(!q)return rows;
  return rows.filter(p=>String(p.caption||"").toLocaleLowerCase("tr").includes(q)||String(userProfile(p.user_id).username||"").toLocaleLowerCase("tr").includes(q));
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
  const music=kind==="music";
  return "<section class='playLicensedPage'><div class='playLicensedIcon'>"+(music?"♫":"▧")+"</div><span class='playEyebrow'>TIKORA PLAY</span><h1>"+(music?"Müzik":"Filmler & Diziler")+"</h1><p>"+(music?"Müzik kataloğu, sanatçı ve plak şirketleriyle lisans anlaşmaları tamamlandığında açılacak.":"Film ve dizi kataloğu, yayın hakları alınan içeriklerle açılacak.")+"</p><div class='playLicenseNotice'><b>"+(music?"Lisanslı müzik kataloğu":"Lisanslı film ve dizi kataloğu")+"</b><small>Şimdilik yalnızca görüntüleme arayüzü hazır. İzinsiz içerik yayınlanmaz.</small></div></section>";
 }
 function renderChannels(){
  const ids=[...new Set(state.videos.map(p=>String(p.user_id)))];
  return "<div class='playPageIntro'><div><span class='playEyebrow'>YAYINCILAR</span><h1>Kanallar</h1><p>TIKORA'da video paylaşan içerik üreticileri.</p></div><button type='button' class='playPrimaryAction' data-play-upload>＋ Video yükle</button></div><div class='playChannelGrid'>"+(ids.map(cardChannel).join("")||empty("Henüz kanal oluşmadı. İlk videoyu yükleyerek kanalını başlat."))+"</div>";
 }
 function render(){
  const tabs=$("playTabs");
  if(tabs)tabs.innerHTML=[sectionTab("home","Ana Sayfa","⌂"),sectionTab("videos","Videolar","▷"),sectionTab("live","Canlı Yayın","◉"),sectionTab("music","Müzik","♫"),sectionTab("movies","Filmler & Diziler","▧"),sectionTab("channels","Kanallar","▣")].join("");
  const content=$("playContent");if(!content)return;
  if(state.tab==="home")content.innerHTML=renderHome();
  else if(state.tab==="videos")content.innerHTML=renderVideos();
  else if(state.tab==="live")content.innerHTML=renderLive();
  else if(state.tab==="music")content.innerHTML=licensedPage("music");
  else if(state.tab==="movies")content.innerHTML=licensedPage("movies");
  else if(state.tab==="channels")content.innerHTML=renderChannels();
  else {
   const categories={kids:{title:"Çocuk",tag:"#çocuk"},sports:{title:"Spor",tag:"#spor"},gaming:{title:"Oyun",tag:"#oyun"},documentary:{title:"Belgesel",tag:"#belgesel"}};
   const category=categories[state.tab]||{title:"Videolar",tag:""};
   content.innerHTML="<div class='playPageIntro'><div><span class='playEyebrow'>TIKORA PLAY · KATEGORİ</span><h1>"+esc(category.title)+"</h1><p>Açıklamasında "+esc(category.tag)+" etiketi bulunan videolar.</p></div><button type='button' class='playPrimaryAction' data-play-upload>＋ Video yükle</button></div><div class='playVideoGrid'>"+(filterVideos().map(cardVideo).join("")||empty("Bu kategoride henüz video yok. Video paylaşırken açıklamana "+category.tag+" etiketini ekleyebilirsin."))+"</div>";
  }
 }
 async function load(force=false){
  if(!getUser())return;
  if(!force&&state.loadedAt&&Date.now()-state.loadedAt<45000){render();return}
  if(state.loading)return state.loading;
  const content=$("playContent");if(content)content.innerHTML="<div class='playLoading'><span class='playLoadingRing'></span><b>TIKORA PLAY hazırlanıyor…</b></div>";
  state.loading=(async()=>{
   const cutoff=new Date(Date.now()-3*60*60*1000).toISOString();
   const results=await Promise.all([
    client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,display_name,avatar_url,is_verified)").eq("media_type","video").order("created_at",{ascending:false}).limit(30),
    client.from("live_streams").select("id,title,stream_url,status,started_at,user_id").eq("status","live").gte("started_at",cutoff).order("started_at",{ascending:false}).limit(20)
   ]);
   const videoResult=results[0],liveResult=results[1];
   state.videos=videoResult.error?[]:(videoResult.data||[]).filter(p=>p.media_url&&options.isVideoVisible?.(p)!==false);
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
  const video=document.createElement("video");video.controls=true;video.playsInline=true;video.preload="metadata";video.src=post.media_url;
  const title=document.createElement("h2");title.textContent=post.caption||"TIKORA videosu";
  const channel=document.createElement("p");channel.className="playDialogChannel";channel.textContent="@"+(p.username||"kullanici");
  const actions=document.createElement("div");actions.className="playDialogActions";
  const likeButton=document.createElement("button");likeButton.type="button";likeButton.textContent="♡ Beğen";likeButton.dataset.like=String(post.id);likeButton.setAttribute("aria-pressed","false");likeButton.onclick=()=>options.onLike?.(post.id);
  const profileButton=document.createElement("button");profileButton.type="button";profileButton.textContent="Kanalı aç";profileButton.onclick=()=>{dialog.close();options.onOpenProfile?.(post.user_id)};
  const commentButton=document.createElement("button");commentButton.type="button";commentButton.textContent="Yorumlar";commentButton.onclick=()=>options.onComments?.(post.id);
  actions.append(likeButton,profileButton,commentButton);dialog.append(close,video,title,channel,actions);document.body.append(dialog);
  close.onclick=()=>dialog.close();dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close()});
  dialog.addEventListener("close",()=>{video.pause();video.removeAttribute("src");dialog.remove()});
  dialog.showModal();video.play().catch(()=>{});
 }
 root.addEventListener("click",event=>{
  const tab=event.target.closest("[data-play-tab]");
  if(tab){state.tab=tab.dataset.playTab;render();return}
  const video=event.target.closest("[data-play-video]");
  if(video){openVideo(video.dataset.playVideo);return}
  const live=event.target.closest("[data-play-live]");
  if(live){const row=state.lives.find(item=>String(item.id)===String(live.dataset.playLive));if(row&&String(row.user_id)===String(getUser()?.id))options.onOpenLive?.();else options.onJoinLive?.(live.dataset.playLive);return}
  const channel=event.target.closest("[data-play-channel]");
  if(channel){options.onOpenProfile?.(channel.dataset.playChannel);return}
  if(event.target.closest("[data-play-upload]")){options.onUpload?.();return}
  if(event.target.closest("[data-play-open-live]")){options.onOpenLive?.();return}
  const hero=event.target.closest("[data-play-hero-action]");
  if(hero){const action=hero.dataset.playHeroAction;state.tab=action==="video"?"videos":action;render();if(action==="video"&&state.videos[0])openVideo(state.videos[0].id);}
 });
 root.addEventListener("input",event=>{
  if(event.target.id==="playSearchInput"){state.search=event.target.value;const cursor=event.target.selectionStart;render();const input=$("playSearchInput");if(input){input.focus();input.setSelectionRange(cursor,cursor)}}
 });
 $("tikoraPlayBack")?.addEventListener("click",()=>options.onBack?.());
 $("playRefresh")?.addEventListener("click",()=>load(true));
 return {load,refresh:()=>load(true),setTab(tab){state.tab=tab;render()},getState:()=>({...state})};
}