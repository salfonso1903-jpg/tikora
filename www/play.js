const esc=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
export function initTikoraPlay(client,options={}){
 const $=id=>document.getElementById(id),root=$("tikoraPlay");
 if(!root)return {load:async()=>{}};
 const state={tab:"home",videos:[],lives:[],profiles:new Map(),loadedAt:0,loading:null,search:"",musicTracks:[],musicLoading:false,musicError:"",musicLoadedAt:0,musicQuery:"",musicRequest:0,musicAudio:null,musicPlayingUrl:"",musicContinue:null,movies:[],moviesLoading:false,moviesError:"",moviesLoadedAt:0,movieDialog:null};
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

 function stopMusicPlayback(){
  if(state.musicAudio){try{state.musicAudio.pause();state.musicAudio.currentTime=0}catch(error){}}
  state.musicAudio=null;state.musicPlayingUrl="";
 }
 async function fetchPlayJson(url,timeoutMs=12000){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{const response=await fetch(url,{signal:controller.signal});if(!response.ok)throw new Error("Sunucu yanıt vermedi ("+response.status+")");return await response.json()}
  finally{clearTimeout(timer)}
 }
 function renderMusicPage(){
  const q=state.musicQuery.trim().toLocaleLowerCase("tr");
  const filtered=q?state.musicTracks.filter(track=>(track.title+" "+track.artist).toLocaleLowerCase("tr").includes(q)):state.musicTracks;
  const list=state.musicLoading&&!state.musicTracks.length?"<div class='playLoading'><span class='playLoadingRing'></span><b>Açık lisanslı müzikler yükleniyor…</b></div>":
   state.musicError&&!state.musicTracks.length?"<div class='playEmpty'><b>"+esc(state.musicError)+"</b><button type='button' data-play-music-retry>Tekrar dene</button></div>":
   !filtered.length?"<div class='playEmpty'><span>♫</span><b>"+(q?"Bu listede eşleşen eser bulunamadı. Daha fazla parça yükleyebilirsin.":"Uygun açık lisanslı ses bulunamadı.")+"</b></div>":
   "<div class='playMusicList'>"+filtered.map(track=>{
    const index=state.musicTracks.indexOf(track),playing=state.musicPlayingUrl===track.url;
    return "<article class='playMusicRow'><div class='playMusicCover'>♫</div><div class='playMusicMeta'><b>"+esc(track.title)+"</b><small>"+esc(track.artist)+"</small><span>"+esc(track.license)+" · "+(playing?"Çalıyor":"Açık lisans")+"</span></div><button type='button' class='playMusicPlay' data-play-music-index='"+index+"' aria-label='"+(playing?"Durdur":"Oynat")+"'>"+(playing?"Ⅱ":"▶")+"</button><a class='playMusicSource' href='"+esc(track.source)+"' target='_blank' rel='noopener noreferrer'>Atıf / Lisans</a></article>";
   }).join("")+"</div>";
  const more=state.musicContinue?"<button type='button' class='playPrimaryAction playMusicMore' data-play-music-more>"+(state.musicLoading?"Yükleniyor…":"Daha fazla müzik yükle")+"</button>":"";
  return "<section class='playMusicPage'><div class='playPageIntro'><div><span class='playEyebrow'>TIKORA PLAY · MÜZİK</span><h1>Açık lisanslı müzik</h1><p>Wikimedia Commons kataloğundaki eserleri keşfet ve dinle.</p></div><button type='button' class='playPrimaryAction' data-play-music-retry>↻ Yenile</button></div><label class='playMusicSearch'><span>⌕</span><input id='playMusicSearchInput' type='search' value='"+esc(state.musicQuery)+"' placeholder='Yüklenen eserlerde ara'></label><div class='playMusicDisclaimer'>Yalnızca CC0, CC BY ve kamu malı lisansları listelenir. Ticari olmayan (NC) ve türev eseri kısıtlayan (ND) lisanslar hariç tutulur. Her eserin kaynak/atıf sayfasını açarak kullanım şartlarını kontrol et.</div>"+list+more+"</section>";
 }
 async function loadMusicCatalog(force=false,append=false){
  if(state.musicLoading)return;
  if(!force&&!append&&state.musicTracks.length&&Date.now()-state.musicLoadedAt<900000){render();return}
  stopMusicPlayback();
  if(!append){state.musicContinue=null;state.musicTracks=[]}
  const request=++state.musicRequest;
  state.musicLoading=true;state.musicError="";render();
  try{
   const params=new URLSearchParams({action:"query",generator:"categorymembers",gcmtitle:"Category:Audio files of music",gcmtype:"file",gcmlimit:"50",prop:"imageinfo",iiprop:"url|mime|mediatype|extmetadata",iiextmetadatalanguage:"en",iiextmetadatafilter:"LicenseShortName|Artist|LicenseUrl",format:"json",origin:"*"});
   if(append&&state.musicContinue)params.set("gcmcontinue",state.musicContinue);
   const json=await fetchPlayJson("https://commons.wikimedia.org/w/api.php?"+params.toString(),15000);
   if(request!==state.musicRequest)return;
   const pages=Object.values(json.query?.pages||{});
   const tracks=pages.map(page=>{
    const info=page.imageinfo?.[0],meta=info?.extmetadata||{};
    const plain=value=>String(value||"").replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();
    return {title:String(page.title||"").replace(/^File:/,""),url:info?.url||"",source:info?.descriptionurl||"",artist:plain(meta.Artist?.value||"Bilinmeyen sanatçı"),license:plain(meta.LicenseShortName?.value||""),mime:info?.mime||"",mediaType:info?.mediatype||""};
   }).filter(track=>track.url&&track.source&&track.mediaType==="AUDIO"&&/^audio\/(mpeg|ogg|wav|flac|mp4|aac)/i.test(track.mime)&&/(CC0|CC BY|Public domain)/i.test(track.license)&&!/(NC|ND)/i.test(track.license));
   const seen=new Set(state.musicTracks.map(track=>track.url));
   state.musicTracks=append?state.musicTracks.concat(tracks.filter(track=>!seen.has(track.url))):tracks;
   state.musicContinue=json.continue?.gcmcontinue||null;
   state.musicLoadedAt=Date.now();
   if(!state.musicTracks.length)state.musicError="Bu katalog sayfasında uygun lisanslı ses bulunamadı. Yeniden deneyebilirsin.";
   else state.musicError="";
  }catch(error){
   if(request!==state.musicRequest)return;
   state.musicError=error?.name==="AbortError"?"Müzik kataloğu zamanında yanıt vermedi. Tekrar deneyebilirsin.":(error?.message||"Müzik kataloğu yüklenemedi.");
  }finally{if(request===state.musicRequest){state.musicLoading=false;render()}}
 }
 function toggleMusicPreview(index){
  const track=state.musicTracks[Number(index)];if(!track?.url)return;
  if(state.musicPlayingUrl===track.url){stopMusicPlayback();render();return}
  stopMusicPlayback();
  const audio=new Audio(track.url);audio.preload="none";state.musicAudio=audio;state.musicPlayingUrl=track.url;
  audio.addEventListener("ended",()=>{if(state.musicAudio===audio){stopMusicPlayback();render()}},{once:true});
  audio.addEventListener("error",()=>{if(state.musicAudio===audio){stopMusicPlayback();render()}},{once:true});
  audio.play().then(()=>render()).catch(error=>{console.warn("TIKORA PLAY müzik çalma hatası:",error);stopMusicPlayback();render()});
  render();
 }
 const isAllowedMovieLicense=value=>{
  const license=String(value||"").toLowerCase();
  if(!license||/-nc(?:-|\/|$)|-nd(?:-|\/|$)/.test(license))return false;
  return license.includes("publicdomain")||license.includes("creativecommons.org/licenses/by/")||license.includes("creativecommons.org/licenses/by-sa/");
 };
 async function loadMoviesCatalog(force=false){
  if(state.moviesLoading)return;
  if(!force&&state.movies.length&&Date.now()-state.moviesLoadedAt<900000){render();return}
  state.moviesLoading=true;state.moviesError="";render();
  try{
   const params=new URLSearchParams({q:"mediatype:movies AND licenseurl:*publicdomain*",output:"json",rows:"12",page:"1"});
   ["identifier","title","year","licenseurl"].forEach(field=>params.append("fl[]",field));
   const search=await fetchPlayJson("https://archive.org/advancedsearch.php?"+params.toString(),15000);
   const docs=(search.response?.docs||[]).filter(item=>item.identifier&&isAllowedMovieLicense(item.licenseurl));
   const verified=await Promise.all(docs.slice(0,10).map(async item=>{
    try{
     const detail=await fetchPlayJson("https://archive.org/metadata/"+encodeURIComponent(item.identifier),12000);
     const license=detail.metadata?.licenseurl||item.licenseurl;
     if(!isAllowedMovieLicense(license))return null;
     const files=(detail.files||[]).filter(file=>/\.mp4$/i.test(file.name||"")&&!file.private);
     if(!files.length)return null;
     files.sort((a,b)=>{const ad=a.source==="derivative"?1:0,bd=b.source==="derivative"?1:0;if(ad!==bd)return bd-ad;return Number(a.size||0)-Number(b.size||0)});
     const file=files[0],path=String(file.name).split("/").map(encodeURIComponent).join("/");
     return {id:item.identifier,title:detail.metadata?.title||item.title||item.identifier,creator:detail.metadata?.creator||"",year:detail.metadata?.year||item.year||"",license:String(license),videoUrl:"https://archive.org/download/"+encodeURIComponent(item.identifier)+"/"+path,source:"https://archive.org/details/"+encodeURIComponent(item.identifier)};
    }catch(error){console.warn("Arşiv film metaverisi atlandı:",item.identifier,error?.message);return null}
   }));
   state.movies=verified.filter(Boolean);state.moviesLoadedAt=Date.now();
   if(!state.movies.length)state.moviesError="Lisansı doğrulanmış ve web oynatımı bulunan kamu malı film bulunamadı. Daha sonra tekrar deneyebilirsin.";
  }catch(error){state.moviesError=error?.name==="AbortError"?"Film arşivi zamanında yanıt vermedi. Tekrar deneyebilirsin.":(error?.message||"Film arşivi yüklenemedi.")}
  finally{state.moviesLoading=false;render()}
 }
 function renderMoviesPage(){
  const content=state.moviesLoading&&!state.movies.length?"<div class='playLoading'><span class='playLoadingRing'></span><b>Lisans bilgileri doğrulanıyor…</b></div>":
   state.moviesError&&!state.movies.length?"<div class='playEmpty'><b>"+esc(state.moviesError)+"</b><button type='button' data-play-movies-retry>Tekrar dene</button></div>":
   !state.movies.length?"<div class='playEmpty'><span>▧</span><b>Henüz uygun film bulunamadı.</b></div>":
   "<div class='playMovieGrid'>"+state.movies.map((movie,index)=>"<article class='playMovieCard'><div class='playMoviePoster'><img loading='lazy' decoding='async' src='https://archive.org/services/img/"+encodeURIComponent(movie.id)+"' alt=''><span>KAMU MALI / AÇIK LİSANS</span></div><div class='playMovieMeta'><b>"+esc(movie.title)+"</b><small>"+esc(movie.year||"Yıl belirtilmemiş")+" · "+esc(movie.license)+"</small>"+(movie.creator?"<small>"+esc(movie.creator)+"</small>":"")+"<button type='button' data-play-movie-index='"+index+"'>▶ Oynat</button><a href='"+esc(movie.source)+"' target='_blank' rel='noopener noreferrer'>Kaynak ve lisans bilgisi</a></div></article>").join("")+"</div>";
  return "<section class='playMoviesPage'><div class='playPageIntro'><div><span class='playEyebrow'>TIKORA PLAY · AÇIK ARŞİV</span><h1>Filmler</h1><p>Yalnızca kamu malı veya açık lisansı doğrulanan, MP4 oynatımı bulunan arşiv içerikleri.</p></div><button type='button' class='playPrimaryAction' data-play-movies-retry>↻ Yenile</button></div><div class='playMovieDisclaimer'>Bu bölümde güncel ticari filmler veya diziler bulunacağı garanti edilmez. Her öğenin kaynak ve lisans sayfası gösterilir.</div>"+content+"</section>";
 }
 function openMovie(index){
  const movie=state.movies[Number(index)];if(!movie?.videoUrl)return;
  if(state.movieDialog?.open){state.movieDialog.close();state.movieDialog=null}
  const dialog=document.createElement("dialog");dialog.className="playMovieDialog";
  const close=document.createElement("button");close.type="button";close.className="playDialogClose";close.textContent="×";close.setAttribute("aria-label","Kapat");
  const title=document.createElement("h2");title.textContent=movie.title;
  const video=document.createElement("video");video.controls=true;video.playsInline=true;video.preload="metadata";video.src=movie.videoUrl;
  const source=document.createElement("a");source.href=movie.source;source.target="_blank";source.rel="noopener noreferrer";source.textContent="Kaynak ve lisans bilgisi";
  dialog.append(close,title,video,source);document.body.append(dialog);
  close.onclick=()=>dialog.close();dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close()});
  dialog.addEventListener("close",()=>{video.pause();video.removeAttribute("src");dialog.remove();if(state.movieDialog===dialog)state.movieDialog=null});
  state.movieDialog=dialog;dialog.showModal();video.play().catch(()=>{});
  const currentUser=getUser();
  if(currentUser?.id){
   likeButton.disabled=true;likeButton.textContent="Beğeni durumu…";
   client.from("likes").select("id").eq("post_id",post.id).eq("user_id",currentUser.id).maybeSingle().then(result=>{
    if(!dialog.isConnected)return;
    if(result.error){console.warn("TIKORA PLAY beğeni durumu alınamadı:",result.error.message);likeButton.textContent="♡ Beğen";return}
    const liked=!!result.data;likeButton.setAttribute("aria-pressed",String(liked));likeButton.classList.toggle("liked",liked);likeButton.textContent=liked?"♥ Beğenildi":"♡ Beğen";
   }).catch(error=>{if(dialog.isConnected){console.warn("TIKORA PLAY beğeni durumu alınamadı:",error);likeButton.textContent="♡ Beğen"}}).finally(()=>{if(dialog.isConnected)likeButton.disabled=false});
  }
 }

 function renderChannels(){
  const ids=[...new Set(state.videos.map(p=>String(p.user_id)))];
  return "<div class='playPageIntro'><div><span class='playEyebrow'>YAYINCILAR</span><h1>Kanallar</h1><p>TIKORA'da video paylaşan içerik üreticileri.</p></div><button type='button' class='playPrimaryAction' data-play-upload>＋ Video yükle</button></div><div class='playChannelGrid'>"+(ids.map(cardChannel).join("")||empty("Henüz kanal oluşmadı. İlk videoyu yükleyerek kanalını başlat."))+"</div>";
 }
 function render(){
  const focused=document.activeElement;
  const focusId=focused?.id;
  const focusStart=focused&&typeof focused.selectionStart==="number"?focused.selectionStart:null;
  const focusEnd=focused&&typeof focused.selectionEnd==="number"?focused.selectionEnd:null;
  const tabs=$("playTabs");
  if(tabs)tabs.innerHTML=[sectionTab("home","Ana Sayfa","⌂"),sectionTab("videos","Videolar","▷"),sectionTab("live","Canlı Yayın","◉"),sectionTab("music","Müzik","♫"),sectionTab("movies","Filmler & Diziler","▧"),sectionTab("channels","Kanallar","▣")].join("");
  const content=$("playContent");if(!content)return;
  if(state.tab==="home")content.innerHTML=renderHome();
  else if(state.tab==="videos")content.innerHTML=renderVideos();
  else if(state.tab==="live")content.innerHTML=renderLive();
  else if(state.tab==="music"){content.innerHTML=renderMusicPage();if(!state.musicTracks.length&&!state.musicLoading&&!state.musicError)void loadMusicCatalog()}
  else if(state.tab==="movies"){content.innerHTML=renderMoviesPage();if(!state.movies.length&&!state.moviesLoading&&!state.moviesError)void loadMoviesCatalog()}
  else if(state.tab==="channels")content.innerHTML=renderChannels();
  else {
   const categories={kids:{title:"Çocuk",tag:"#çocuk"},sports:{title:"Spor",tag:"#spor"},gaming:{title:"Oyun",tag:"#oyun"},documentary:{title:"Belgesel",tag:"#belgesel"}};
   const category=categories[state.tab]||{title:"Videolar",tag:""};
   content.innerHTML="<div class='playPageIntro'><div><span class='playEyebrow'>TIKORA PLAY · KATEGORİ</span><h1>"+esc(category.title)+"</h1><p>Açıklamasında "+esc(category.tag)+" etiketi bulunan videolar.</p></div><button type='button' class='playPrimaryAction' data-play-upload>＋ Video yükle</button></div><div class='playVideoGrid'>"+(filterVideos().map(cardVideo).join("")||empty("Bu kategoride henüz video yok. Video paylaşırken açıklamana "+category.tag+" etiketini ekleyebilirsin."))+"</div>";
  }
 
  if((focusId==="playMusicSearchInput"||focusId==="playSearchInput")&&content.contains(document.getElementById(focusId))){
   const next=$(focusId);next?.focus({preventScroll:true});
   if(focusStart!==null&&focusEnd!==null)try{next?.setSelectionRange(focusStart,focusEnd)}catch(error){}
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
  if(tab){const next=tab.dataset.playTab;if(state.tab==="music"&&next!=="music")stopMusicPlayback();state.tab=next;render();return}
  const video=event.target.closest("[data-play-video]");
  if(video){openVideo(video.dataset.playVideo);return}
  const live=event.target.closest("[data-play-live]");
  if(live){const row=state.lives.find(item=>String(item.id)===String(live.dataset.playLive));if(row&&String(row.user_id)===String(getUser()?.id))options.onOpenLive?.();else options.onJoinLive?.(live.dataset.playLive);return}
  const channel=event.target.closest("[data-play-channel]");
  if(channel){options.onOpenProfile?.(channel.dataset.playChannel);return}
  const musicPlay=event.target.closest("[data-play-music-play]");
  if(musicPlay){toggleMusicPreview(musicPlay.dataset.playMusicIndex);return}
  if(event.target.closest("[data-play-music-retry]")){state.musicLoadedAt=0;void loadMusicCatalog(true);return}
  if(event.target.closest("[data-play-music-more]")){void loadMusicCatalog(false,true);return}
  const moviePlay=event.target.closest("[data-play-movie-index]");
  if(moviePlay){openMovie(moviePlay.dataset.playMovieIndex);return}
  if(event.target.closest("[data-play-movies-retry]")){state.moviesLoadedAt=0;void loadMoviesCatalog(true);return}
  if(event.target.closest("[data-play-upload]")){options.onUpload?.();return}
  if(event.target.closest("[data-play-open-live]")){options.onOpenLive?.();return}
  const hero=event.target.closest("[data-play-hero-action]");
  if(hero){const action=hero.dataset.playHeroAction;state.tab=action==="video"?"videos":action;render();if(action==="video"&&state.videos[0])openVideo(state.videos[0].id);}
 });
 root.addEventListener("input",event=>{
  if(event.target.id==="playSearchInput"){state.search=event.target.value;const cursor=event.target.selectionStart;render();const input=$("playSearchInput");if(input){input.focus();input.setSelectionRange(cursor,cursor)}}
  if(event.target.id==="playMusicSearchInput"){state.musicQuery=event.target.value;render()}
 });
 $("tikoraPlayBack")?.addEventListener("click",()=>options.onBack?.());
 $("playRefresh")?.addEventListener("click",()=>{if(state.tab==="music"){state.musicLoadedAt=0;void loadMusicCatalog(true)}else if(state.tab==="movies"){state.moviesLoadedAt=0;void loadMoviesCatalog(true)}else void load(true)});
 return {load,refresh:()=>load(true),stopMedia:stopMusicPlayback,setTab(tab){if(state.tab==="music"&&tab!=="music")stopMusicPlayback();state.tab=tab;render()},getState:()=>({...state})};
}