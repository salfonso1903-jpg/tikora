import { createClient } from "@supabase/supabase-js";
import { registerPlugin, Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Share } from "@capacitor/share";
import { Clipboard } from "@capacitor/clipboard";
import { NativePurchases, PURCHASE_TYPE } from "@capgo/native-purchases";
import { initializeTikoraAds, updateTikoraAdsForScreen, onTikoraReelCompleted } from "./ads.js";
import { initTikoraGiftSystem } from "./gifts.js";
import { initTikoraPlay } from "./play.js";
import { initTikoraPlayAdmin } from "./play-admin.js";
import * as tus from "tus-js-client";
import { initTikoraMarket } from "./marketplace.js";
import { initTikoraBiometricSecurity, openTikoraSecuritySettings, setTikoraBiometricEnabled } from "./biometric.js";
const cfg=window.TIKORA_CONFIG||{};
if(!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
  document.addEventListener("DOMContentLoaded",()=>{const a=document.getElementById("authMsg");if(a)a.textContent="Supabase ayarı bulunamadı. www/config.js dosyasını kontrol edin.";});
  throw new Error("TIKORA Supabase config missing");
}
const client=createClient(cfg.supabaseUrl,cfg.supabaseAnonKey);
const TikoraIntegrity = registerPlugin("TikoraIntegrity");
// Start the Supabase TLS connection before the first authenticated data request.
try{
 const link=document.createElement("link");
 link.rel="preconnect";link.href=new URL(cfg.supabaseUrl).origin;
 link.crossOrigin="anonymous";link.dataset.tikoraSupabasePreconnect="1";
 document.head.appendChild(link);
}catch(error){console.debug("Supabase connection warm-up skipped:",error)}

initTikoraMarket(client,{getUser:()=>user,navigate:name=>showScreen(name)});
const $=id=>document.getElementById(id);
// Bind bottom navigation immediately, before optional screen initializers.
// This keeps navigation alive even if a later feature initializer throws.
document.querySelectorAll('#nav [data-screen]').forEach(button=>{
 button.addEventListener('click',event=>{
  event.preventDefault();event.stopImmediatePropagation();
  const name=button.dataset.screen;
  const app=document.getElementById('app'),nav=document.getElementById('nav');
  if(app){app.hidden=false;app.style.display='block';}
  if(nav){nav.hidden=false;nav.style.display='flex';}
  document.querySelectorAll('main .screen').forEach(screen=>{
   const active=screen.id===name;screen.hidden=!active;
   screen.style.display=active?'block':'none';
  });
  document.body.classList.toggle('screen-home',name==='home');
  document.body.classList.toggle('screen-profile',name==='profile');
  document.querySelectorAll('#nav button').forEach(item=>item.classList.toggle('active',item===button));
  // Let showScreen capture the previous screen before it updates route history.
  try{showScreen(name)}catch(error){console.error('Ekran geçişi hatası:',error)}
 },{capture:true});
});
// Bind login immediately after the Supabase client and DOM helpers are ready.
// This keeps login usable even if a later screen initializer throws.
const loginButtonEarly=$("signIn");
if(loginButtonEarly){
 loginButtonEarly.type="button";
 loginButtonEarly.addEventListener("click",event=>{
  event.preventDefault();
  if(loginButtonEarly.dataset.busy==="1")return;
  loginButtonEarly.dataset.busy="1";
  Promise.resolve(signInWithIdentifier()).finally(()=>{loginButtonEarly.dataset.busy="0"});
 });
}
window.addEventListener("error",event=>{
 const message=event?.message||"Bilinmeyen JavaScript hatası";
 const authMessage=$("authMsg");
 if(authMessage && !$("auth")?.hidden) authMessage.textContent="Uygulama hatası: "+message;
});
window.addEventListener("unhandledrejection",event=>{
 const reason=event?.reason;
 const authMessage=$("authMsg");
 if(authMessage && !$("auth")?.hidden) authMessage.textContent="Giriş ekranı hatası: "+(reason?.message||String(reason||"Bilinmeyen hata"));
});
let user=null,profile=null,activePeer=null,posts=[];
let userPrefs={archive_ids:[],favorite_ids:[],muted_ids:[],restricted_ids:[],close_friend_ids:[],hide_like_counts:false,notifications_enabled:true,live_notifications_enabled:true,reduce_motion:false,large_text:false,high_contrast:false,data_saver:false,auto_save_media:false,quiet_notifications:false,story_replies:true,allow_tags:'everyone',allow_mentions:'everyone',comment_filter:false,hidden_words:'',language:'tr',daily_limit_minutes:0};
const loadState={feedPromise:null,videoPromise:null,inboxPromise:null,storiesPromise:null,feedLoadedAt:0,feedCacheKey:"",videoLoadedAt:0,inboxLoadedAt:0,storiesLoadedAt:0,profileLoadedAt:0,profileCacheUserId:"",settingsLoadedAt:0,settingsCacheUserId:""};
window.tikoraPlayController=initTikoraPlay(client,{getUser:()=>user,isVideoVisible:post=>!userPrefs.muted_ids.includes(String(post.user_id))&&!userPrefs.archive_ids.includes(String(post.id)),onBack:()=>showScreen("profile"),onReturnToTikoraHome:()=>showScreen("home"),onOpenProfile:id=>openUser(id),onComments:id=>showComments(id),onJoinLive:id=>joinTikoraLive(id),onLike:id=>toggleLike(id),onOpenLive:()=>{if(window.tikoraLiveJoined)showScreen("live");else prepareTikoraLiveScreen()},onUpload:()=>openTikoraVideoUpload()});
window.tikoraPlayAdminController=initTikoraPlayAdmin(client,{getUser:()=>user,onBack:()=>showScreen("profile")});
async function checkTikoraPlayAdminAccess(signedInUser=user){
 const button=$("tikoraPlayAdminButton");if(!button||!signedInUser?.id)return false;
 const access=await window.tikoraPlayAdminController?.checkAccess?.().catch(()=>false);
 if(user?.id===signedInUser.id)button.hidden=!access;
 return !!access;
}
$("tikoraPlayAdminButton")?.addEventListener("click",()=>showScreen("tikoraPlayAdmin"));
// Remember where the user opened the live screen so its back button returns to the right place.
document.getElementById("liveBackBtn")?.addEventListener("click",()=>{
 const destination=window.tikoraLiveReturnScreen||"profile";
 window.tikoraLiveReturnScreen=null;
 document.body.classList.remove("tikora-live-mode");
 showScreen(destination);
});
window.tikoraFeedMode=window.tikoraFeedMode||"forYou";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function chatBodyHtml(body){const m=String(body||"").match(/^\[TIKORA_MEDIA:(image|video|audio)\](https?:\/\/\S+)$/);if(!m)return esc(body).replace(/\n/g,"<br>");const url=esc(m[2]);return m[1]==="image"?`<img class="dmMedia" src="${url}" alt="Paylaşılan fotoğraf">`:m[1]==="video"?`<video class="dmMedia" controls playsinline src="${url}"></video>`:`<audio controls src="${url}"></audio>`;}
function toast(s){$("toast").textContent=s;$("toast").style.display="block";setTimeout(()=>$("toast").style.display="none",3000)}
const TIKORA_PUBLIC_URL="tikora://invite";
async function copyTikoraInviteLink(){
 const value=TIKORA_PUBLIC_URL;
 try{await Clipboard.write({string:value});toast("TIKORA bağlantısı kopyalandı");return true}catch(nativeError){}
 try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(value);toast("TIKORA bağlantısı kopyalandı");return true}}catch(webError){}
 let field;
 try{field=document.createElement("textarea");field.value=value;field.setAttribute("readonly","");field.setAttribute("aria-hidden","true");field.style.cssText="position:fixed;left:8px;top:8px;width:2px;height:2px;opacity:.01;z-index:2147483647;font-size:16px";document.body.appendChild(field);field.focus();field.select();field.setSelectionRange(0,value.length);if(document.execCommand("copy")){toast("TIKORA bağlantısı kopyalandı");return true}}catch(fallbackError){}
 finally{if(field?.parentNode)field.parentNode.removeChild(field)}
 toast("Bağlantı kopyalanamadı. Telefonun pano iznini kontrol et.");return false;
}
async function shareTikoraInviteLink(){
 const data={title:"TIKORA",text:"TIKORA'ya katıl! Uygulamayı açmak için: "+TIKORA_PUBLIC_URL,url:TIKORA_PUBLIC_URL};
 try{await Share.share({...data,dialogTitle:"TIKORA'yı paylaş"});return}catch(nativeError){if(nativeError?.name==="AbortError"||/cancel/i.test(String(nativeError?.message||""))){toast("Paylaşım iptal edildi");return}}
 try{if(navigator.share){await navigator.share(data);return}}catch(webError){if(webError?.name==="AbortError"||/cancel/i.test(String(webError?.message||""))){toast("Paylaşım iptal edildi");return}}
 const copied=await copyTikoraInviteLink();if(copied)toast("Paylaşım menüsü açılamadı; bağlantı panoya kopyalandı.");
}
async function shareTikoraLiveInvite(){
 const live=tikoraLiveRecord;
 if(!live?.stream_url){toast("Aktif canlı yayın davet bilgisi bulunamadı");return}
 const hostName=profile?.display_name||profile?.username||"Bir TIKORA kullanıcısı";
 const liveTitle=live.title||"Canlı yayın";
 const text=hostName+" seni TIKORA canlı yayınına davet ediyor: "+liveTitle+". Katılmak için TIKORA uygulamasını açıp Canlı Yayınlar bölümünden bu yayını seç. Yayın kodu: "+live.stream_url;
 const data={title:"TIKORA canlı yayın daveti",text};
 try{await Share.share({...data,dialogTitle:"Canlı yayına arkadaş davet et"});return}
 catch(nativeError){if(nativeError?.name==="AbortError"||/cancel/i.test(String(nativeError?.message||""))){toast("Davet paylaşımı iptal edildi");return}console.warn("Yerel paylaşım menüsü açılamadı:",nativeError)}
 try{if(navigator.share){await navigator.share(data);return}}
 catch(webError){if(webError?.name==="AbortError"||/cancel/i.test(String(webError?.message||""))){toast("Davet paylaşımı iptal edildi");return}console.warn("Web paylaşımı açılamadı:",webError)}
 try{await Clipboard.write({string:text});toast("Davet metni kopyalandı; arkadaşına gönderebilirsin");return}
 catch(clipboardError){console.error("Canlı yayın daveti paylaşılamadı:",clipboardError)}
 toast("Davet paylaşılamadı. Tekrar dene.");
}
function authView(on){document.body.classList.toggle("signed-out",!on);$("auth").hidden=on;$("app").hidden=!on;$("nav").hidden=!on;if(on)initTikoraBackNavigation()}
async function performTikoraLogout(){
 const buttons=[...document.querySelectorAll("#settingsLogout,[data-menu-action=\"logout\"]")];buttons.forEach(button=>button.disabled=true);
 try{
  const {error}=await client.auth.signOut();if(error)throw error;
  user=null;profile=null;activePeer=null;activeGroupId=null;window.tikoraCurrentScreen="home";
  document.querySelectorAll("dialog[open]").forEach(dialog=>{try{dialog.close()}catch(_){ }});
  authView(false);$("email").value="";$("password").value="";$("authMsg").textContent="Çıkış yapıldı. Yeniden giriş yapabilirsin.";
  setAuthMode("login");toast("TIKORA hesabından çıkış yapıldı.");
 }catch(error){console.error("TIKORA çıkış hatası:",error);toast("Çıkış yapılamadı: "+(error?.message||"Tekrar dene"));buttons.forEach(button=>button.disabled=false)}
}
function runWhenIdle(task,timeout=1200){if("requestIdleCallback"in window)window.requestIdleCallback(()=>{try{task()}catch(e){console.warn("Arka plan görevi tamamlanamadı",e)}},{timeout});else setTimeout(()=>{try{task()}catch(e){console.warn("Arka plan görevi tamamlanamadı",e)}},Math.min(timeout,700))}
// Pull-to-refresh on the home feed only. Ignore horizontal gestures and scrolled content.
(function bindHomePullToRefresh(){
 let startX=0,startY=0,tracking=false,refreshing=false;
 const home=()=>document.getElementById("home");
 const isAtTop=()=>{
  const h=home();if(!h)return false;
  const feed=document.getElementById("feed");
  return Math.max(h.scrollTop||0,feed?.scrollTop||0,window.scrollY||0,document.documentElement.scrollTop||0)<=2;
 };
 document.addEventListener("touchstart",event=>{
  if(window.tikoraCurrentScreen!=="home"||!event.touches||event.touches.length!==1||!isAtTop()){tracking=false;return}
  startX=event.touches[0].clientX;startY=event.touches[0].clientY;tracking=true;
 },{passive:true});
 document.addEventListener("touchmove",event=>{
  if(!tracking||!event.touches||event.touches.length!==1)return;
  const dx=event.touches[0].clientX-startX,dy=event.touches[0].clientY-startY;
  if(Math.abs(dx)>Math.abs(dy)||dy<0)tracking=false;
 },{passive:true});
 document.addEventListener("touchend",async event=>{
  if(!tracking){tracking=false;return}
  tracking=false;
  if(window.tikoraCurrentScreen!=="home"||!isAtTop()||!event.changedTouches?.length)return;
  const touch=event.changedTouches[0],dy=touch.clientY-startY,dx=touch.clientX-startX;
  if(dy<85||Math.abs(dx)>Math.max(45,dy*.6)||refreshing)return;
  refreshing=true;
  const feed=document.getElementById("feed");
  if(feed)feed.dataset.loaded="0";
  try{await Promise.all([loadFeed(true),loadStories(true)]);}
  catch(error){console.warn("Ana sayfa yenileme tamamlanamadı:",error)}
  finally{refreshing=false}
 },{passive:true});
})();
function showScreen(name,opts={}){
 // While moving from the story picker into Live, ignore stale dialog/history navigation.
 if(window.tikoraStoryLiveTransition&&name!=="live")return;
 if(name!=="live"&&!opts.fromPop)window.tikoraLiveNavigationPending=false;
 const target=$(name);
 if(!target)return;
 if(name==="messages"){
  const header=target.querySelector(".dmInboxHeader"),actions=target.querySelector(".dmHeaderActions"),search=target.querySelector(".dmSearchWrap");
  if(header){header.hidden=false;header.style.setProperty("display","flex","important");header.style.setProperty("visibility","visible","important");header.style.setProperty("min-height","58px","important");}
  if(actions){actions.hidden=false;actions.style.setProperty("display","flex","important");actions.style.setProperty("visibility","visible","important");actions.style.setProperty("opacity","1","important");}
  actions?.querySelectorAll("button").forEach(button=>{button.hidden=false;button.style.setProperty("display","grid","important");button.style.setProperty("visibility","visible","important");button.style.setProperty("opacity","1","important");});
  if(search){search.hidden=false;search.style.setProperty("display","flex","important");search.style.setProperty("visibility","visible","important");search.style.setProperty("opacity","1","important");}
 }
 const previous=window.tikoraCurrentScreen;
 if(!opts.fromPop&&window.tikoraBackReady&&name!==previous)history.pushState({tikoraScreen:name},"","#"+name);
 // Always reconcile visibility, even when the logical screen name already matches.
 document.querySelectorAll("main .screen").forEach(screen=>{const active=screen===target;screen.hidden=!active;screen.style.setProperty("display",active?"block":"none","important");});
 target.hidden=false;
 target.style.setProperty("display","block","important");
 window.tikoraCurrentScreen=name;
 const app=$("app"),nav=$("nav");
 const liveMode=name==="live";
 const playMode=name==="tikoraPlay";
 document.body.classList.toggle("tikora-live-mode",liveMode);
 if(app){app.hidden=false;app.style.display="block";}
 if(nav){const hideGlobalNav=liveMode||playMode;nav.hidden=hideGlobalNav;nav.style.setProperty("display",hideGlobalNav?"none":"flex","important");}
 // Keep optional ad work off the navigation critical path so the destination paints first.
 runWhenIdle(()=>{if(window.tikoraCurrentScreen===name)updateTikoraAdsForScreen(name).catch(error=>console.warn("Reklam ekranı güncellenemedi:",error))},900);
 document.body.classList.toggle("screen-home",name==="home");
 document.body.classList.toggle("screen-profile",name==="profile");
 document.body.classList.toggle("screen-play",name==="tikoraPlay");
 const activeNav=document.querySelector("#nav button.active");
 const nextNav=document.querySelector(`#nav [data-screen="${CSS.escape(name==="tikoraPlay"?"reels":name)}"]`);
 if(activeNav&&activeNav!==nextNav)activeNav.classList.remove("active");
 if(nextNav)nextNav.classList.add("active");
 // Let the browser paint the destination before starting network-heavy screen loading.
 requestAnimationFrame(()=>{
  if(window.tikoraCurrentScreen!==name)return;
  if(name==="home"){loadFeed();loadStories();}
  else if(name==="reels")loadVideos();
  else if(name==="explore"){if($("search"))$("search").value="";if(!opts.preserveExplore&&$("searchResults"))$("searchResults").innerHTML="";}
  else if(name==="messages"&&!opts.skipInbox){ensureDmInboxChrome();activeGroupId=null;if($("inboxList"))$("inboxList").hidden=false;if($("dmSearch")?.parentElement)$("dmSearch").parentElement.hidden=false;if($("chatArea"))$("chatArea").innerHTML="";loadInbox();refreshMessageRequestCount();}
  else if(name==="market")window.dispatchEvent(new CustomEvent("tikora-market-refresh"));
  else if(name==="tikoraPlay")window.tikoraPlayController?.load().catch(error=>console.warn("TIKORA PLAY açılamadı:",error));
  else if(name==="tikoraPlayAdmin")window.tikoraPlayAdminController?.load().catch(error=>console.warn("TIKORA PLAY yönetici paneli açılamadı:",error));
  else if(name==="notifications")loadNotifications();
  else if(name==="live"&&!tikoraLiveStarting){preloadTikoraJitsi().catch(error=>console.warn("Canlı yayın servisi önceden yüklenemedi:",error));loadLiveStreams().catch(error=>console.error("Canlı yayın listesi yüklenemedi:",error));}
  else if(name==="profile"&&!opts.skipProfile)loadProfile().catch(error=>{console.error("Profil yüklenemedi:",error);const box=$("myProfile");if(box)box.innerHTML='<div class="profileGridEmpty"><b>Profil yüklenemedi</b><span>Bağlantını kontrol edip profili yeniden aç.</span><button type="button" id="retryProfileLoad">Tekrar dene</button></div>';$("retryProfileLoad")?.addEventListener("click",()=>loadProfile().catch(e=>{console.error(e);toast("Profil yüklenemedi: "+(e?.message||"Bilinmeyen hata"))}))});
  else if(name==="settings")loadSettings().catch(error=>{console.error("Ayarlar ekranı açılamadı:",error);const hub=$("settingsHub");if(hub)hub.innerHTML='<div class="settingsTop"><button type="button" id="settingsRetryBack">‹</button><h2>Ayarlar ve hareketler</h2></div><p class="settingsInfo">Ayarlar yüklenirken hata oluştu. Tekrar deneyebilirsin.</p><button type="button" id="settingsRetry">Tekrar dene</button>';$("settingsRetryBack")?.addEventListener("click",()=>showScreen("profile"));$("settingsRetry")?.addEventListener("click",()=>loadSettings().catch(e=>toast("Ayarlar açılamadı: "+(e?.message||"Bilinmeyen hata"))))});
 });
}

function initTikoraBackNavigation(){
 if(window.tikoraBackReady)return;
 window.tikoraBackReady=true;
 const initial=document.querySelector(".screen:not([hidden])")?.id||"home";
 window.tikoraCurrentScreen=initial;
 history.replaceState({tikoraScreen:initial,tikoraRoot:true},"",location.pathname+location.search);
 history.pushState({tikoraScreen:initial,tikoraRoot:true},"",location.pathname+location.search);
 const nativeShow=HTMLDialogElement.prototype.showModal;
 const nativeClose=HTMLDialogElement.prototype.close;
 const isTransientInboxDialog=dialog=>dialog?.classList?.contains("dmRequestsDialog")||dialog?.classList?.contains("dmGroupDialog");
 HTMLDialogElement.prototype.showModal=function(){
  // Inbox sheets stay inside Messages; they must not add a route history entry.
  if(!this.open&&!this.classList.contains("storyComposerDialog")&&!isTransientInboxDialog(this)){history.pushState({tikoraDialog:true,tikoraScreen:window.tikoraCurrentScreen||"home"},"",location.pathname+location.search)}
  return nativeShow.call(this);
 };
 document.addEventListener("close",function(event){
  const dialog=event.target;
  if(!(dialog instanceof HTMLDialogElement)||dialog.__tikoraClosingFromPop||isTransientInboxDialog(dialog))return;
  if(history.state&&history.state.tikoraDialog)history.back();
 },true);
 // Android hardware/system back button: close the top dialog or return to the previous in-app screen.
 try{
  App.addListener("backButton",()=>{
   // The Android back callback can be emitted as a side effect of dismissing
   // the story picker. Ignore it while the story-to-Live transition is active.
   if(window.tikoraLiveNavigationPending||window.tikoraStoryLiveTransition||tikoraLiveStarting||(window.tikoraLiveTransitionGuardUntil||0)>Date.now())return;
   const openDialogs=Array.from(document.querySelectorAll("dialog[open]"));
   if(openDialogs.length){openDialogs[openDialogs.length-1].close();return;}
   const current=window.tikoraCurrentScreen||"home";
   if(current==="tikoraPlay"&&history.state?.tikoraPlayTab){history.back();return;}
   if(current!=="home"&&history.state&&!history.state.tikoraRoot){history.back();return;}
   if(current!=="home"){showScreen("home",{fromPop:true});history.replaceState({tikoraScreen:"home",tikoraRoot:true},"",location.pathname+location.search);}
   // At the home screen, consume the back action instead of closing the app.
  }).catch(error=>console.warn("Android geri tuşu dinleyicisi başlatılamadı",error));
 }catch(error){console.warn("Android geri tuşu desteği yüklenemedi",error)}
 window.addEventListener("popstate",function(event){
  if(window.tikoraLiveNavigationPending||window.tikoraStoryLiveTransition||tikoraLiveStarting||(window.tikoraLiveTransitionGuardUntil||0)>Date.now()){
   // Android WebView may dispatch the dialog-related popstate after the
   // story picker was removed. Keep the Live route pinned through that
   // delayed event instead of restoring the stale Home history entry.
   try{showScreen("live",{fromPop:true});}catch(error){console.error("Canlı yayın ekranı geri dönüşten korunamadı:",error)}
   try{history.replaceState({tikoraScreen:"live"},"",location.pathname+location.search+"#live");}catch(error){console.warn("Canlı yayın geçmişi güncellenemedi:",error)}
   clearTimeout(window.tikoraLiveNavigationTimer);
   window.tikoraLiveNavigationTimer=setTimeout(()=>{
    if(!tikoraLiveStarting){
     window.tikoraLiveNavigationPending=false;
     window.tikoraStoryLiveTransition=false;
    }
    window.tikoraLiveTransitionGuardUntil=0;
   },12000);
   return;
  }
  const openDialogs=Array.from(document.querySelectorAll("dialog[open]"));
  if(openDialogs.length){
   const top=openDialogs[openDialogs.length-1];
   top.__tikoraClosingFromPop=true;
   top.close();
   top.__tikoraClosingFromPop=false;
   return;
  }
  const target=event.state&&event.state.tikoraScreen?event.state.tikoraScreen:"home";
  if(target==="tikoraPlay"&&document.getElementById("tikoraPlay")){
   showScreen("tikoraPlay",{fromPop:true});
   window.tikoraPlayController?.setTab(event.state?.tikoraPlayTab||"home",{fromPop:true});
   return;
  }
  if(document.getElementById(target)&&!document.getElementById(target).hidden||document.getElementById(target)){
   showScreen(target,{fromPop:true});
  }else{
   showScreen("home",{fromPop:true});
  }
  if(event.state&&event.state.tikoraRoot){
   history.pushState({tikoraScreen:window.tikoraCurrentScreen||"home",tikoraRoot:true},"",location.pathname+location.search);
  }
 });
}

function safeErr(e){toast(e?.message||"Bir hata oluştu")}
async function signInWithIdentifier(){
 const username=$("email").value.trim().replace(/^@/,""),password=$("password").value;
 if(!username||!password){$("authMsg").textContent="Kullanıcı adını ve şifreni gir.";return}
 const button=$("signIn");button.disabled=true;button.textContent="Giriş yapılıyor…";
 $("authMsg").textContent="Giriş isteği gönderiliyor…";
 try{
  const {data:loginData,error:loginError}=await client.functions.invoke("username-login",{body:{username,password}});
  if(loginError){
   let message="Giriş yapılamadı. Kullanıcı adını ve şifreni kontrol et. Şifreni hatırlamıyorsan Şifremi unuttum seçeneğini kullan.";
   try{const detail=await loginError.context?.json();if(detail?.error)message=detail.error}catch{}
   $("authMsg").textContent=message;return;
  }
  const session=loginData?.session;
  if(!session?.access_token||!session?.refresh_token){$("authMsg").textContent="Sunucu yanıt verdi ancak oturum bilgisi eksik. Tekrar dene.";return}
  $("authMsg").textContent="Giriş doğrulandı. Oturum telefona kaydediliyor…";
  const {data,error}=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(error)throw new Error("Oturum açılamadı: "+error.message);
  let activeSession=data?.session;
  if(!activeSession?.access_token){
   const check=await client.auth.getSession();
   if(check.error)throw new Error("Oturum kontrolü başarısız: "+check.error.message);
   activeSession=check.data?.session;
  }
  if(!activeSession?.access_token)throw new Error("Oturum telefona kaydedilemedi. Uygulama verilerini silmeden tekrar dene.");
  user=data?.user||activeSession.user;
  if(!user)throw new Error("Giriş doğrulandı ancak kullanıcı bilgisi alınamadı.");
  $("authMsg").textContent="Oturum açıldı. TIKORA ana sayfası hazırlanıyor…";
  await afterAuth();
 }catch(e){
  console.error("TIKORA giriş hatası:",e);
  $("authMsg").textContent=e?.message||"Giriş sırasında beklenmeyen bir hata oluştu.";
 }
 finally{button.disabled=false;button.textContent="Giriş yap"}
}
function renderTopIdentity(username,isPrivate=false){
 const add=$("addBtn");if(!add)return;
 let identity=$("profileTopIdentity");
 if(!identity){identity=document.createElement("div");identity.id="profileTopIdentity";identity.className="profileTopIdentity";add.insertAdjacentElement("afterend",identity);}
 identity.innerHTML=(isPrivate?'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>':"")+'<b>'+esc(username||"kullanici")+'</b><span class="profileTopChevron">⌄</span><i></i>';
 identity.style.setProperty("color","#f5f5f7","important");identity.style.setProperty("opacity","1","important");identity.style.setProperty("visibility","visible","important");identity.style.setProperty("z-index","30","important");
 identity.querySelector("b")?.style.setProperty("color","#f5f5f7","important");identity.querySelector(".profileTopChevron")?.style.setProperty("color","#f5f5f7","important");identity.querySelector("svg")?.style.setProperty("stroke","#f5f5f7","important");
 identity.setAttribute("role","button");identity.setAttribute("tabindex","0");identity.setAttribute("aria-label","Akış seçenekleri");identity.setAttribute("aria-haspopup","true");identity.setAttribute("aria-expanded","false");
}
async function afterAuth(){
 if(!user)return;
 const signedInUser=user;
 const fallbackName=user.user_metadata?.username||(user.email||user.phone||"tikora").split("@")[0];
 profile={id:user.id,username:fallbackName,display_name:fallbackName};
 renderTopIdentity(fallbackName,false);
 const headerName=$("headerAccountName");if(headerName)headerName.textContent=fallbackName;
 runWhenIdle(()=>checkTikoraPlayAdminAccess(signedInUser).catch(error=>console.warn("Yönetici yetkisi kontrol edilemedi:",error)),700);
 client.auth.getSession().then(({data})=>rememberDeviceAccount(data?.session)).catch(e=>console.warn("Hesap listesi güncellenemedi",e));
 // Reveal the app immediately; non-essential network work waits until after the first paint.
 document.body.classList.remove("signed-out");
 $("auth").hidden=true;$("auth").style.display="none";
 $("app").hidden=false;$("app").style.display="block";
 runWhenIdle(()=>refreshTikoraSubscriptionEntitlement().finally(()=>initializeTikoraAds().catch(error=>console.warn("AdMob başlatılamadı:",error))),350);
 runWhenIdle(()=>refreshTikoraAppIntegrity(),1200);
 initTikoraBiometricSecurity({onPasswordFallback:async()=>{await client.auth.signOut();user=null;authView(false);}}).catch(error=>console.warn("Biyometrik güvenlik başlatılamadı:",error));
 const nav=$("nav");
 if(nav){nav.hidden=false;nav.removeAttribute("hidden");nav.style.setProperty("display","flex","important");}
 document.querySelectorAll("main .screen").forEach(screen=>{screen.hidden=screen.id!=="home";});
 document.body.classList.add("screen-home");
 try{initTikoraBackNavigation()}catch(e){console.warn("Geri gezinme başlatılamadı",e)}
 window.tikoraPrefsReady=loadUserPrefs().catch(e=>console.warn("Kullanıcı tercihleri yüklenemedi",e));
 try{startTikoraUsageTracking()}catch(e){console.warn("Kullanım takibi başlatılamadı",e)}
 try{showScreen("home")}catch(e){console.warn("Ana sayfa geçişi tamamlanamadı",e);$("home").hidden=false;}
 // Stories load only while Home is active; showScreen("home") owns their refresh.
 runWhenIdle(()=>refreshNotificationCount().catch(e=>console.warn("Bildirim sayısı yüklenemedi",e)),1800);
 // Hidden screens are loaded on demand by showScreen(); avoid competing with the home feed on mobile data.
 runWhenIdle(()=>{try{startNotificationRealtime()}catch(e){console.warn("Bildirim bağlantısı başlatılamadı",e)}},2200);
 runWhenIdle(()=>client.from("profiles").select("*").eq("id",signedInUser.id).maybeSingle().then(async({data,error})=>{
  if(user?.id!==signedInUser.id||error)return;
  if(data){profile=data;renderTopIdentity(data.username||fallbackName,!!data.is_private);updateLaunchPlanUI(data);refreshLaunchCampaign();return}
  const created=await client.from("profiles").insert({id:signedInUser.id,username:fallbackName,display_name:fallbackName}).select().single();
  if(!created.error&&user?.id===signedInUser.id){profile=created.data;updateLaunchPlanUI(created.data);refreshLaunchCampaign()}
 }).catch(e=>console.warn("Profil bilgisi yüklenemedi",e)),2500);
}
function updateLaunchPlanUI(p=profile){const card=document.querySelector(".billingCurrentPlan");if(!card)return;const title=card.querySelector("h3"),desc=card.querySelector("p");if(!title||!desc)return;const end=p?.premium_trial_ends_at?new Date(p.premium_trial_ends_at):null;const active=!!(p?.founder_slot&&end&&end.getTime()>Date.now());if(active){title.textContent="2 Ay Ücretsiz TIKORA Premium";desc.textContent="İlk 100 kullanıcı kampanyası kapsamında Premium ayrıcalıkların ücretsiz. Deneme bitişi: "+end.toLocaleDateString("tr-TR")+". Mavi tik hesabında kalıcı olarak tanımlandı."}else if(p?.founder_slot){title.textContent="TIKORA İlk 100 Üyesi";desc.textContent="Mavi tik ayrıcalığın kalıcı. Ücretsiz Premium deneme süren sona erdi; ödeme sistemi henüz açılmadı."}else{title.textContent="Ücretsiz TIKORA";desc.textContent="Temel TIKORA özelliklerini ücretsiz kullanmaya devam edebilirsin."}}
async function refreshLaunchCampaign(){const count=await client.from("profiles").select("id",{count:"exact",head:true}).not("founder_slot","is",null);const progress=$("launchCampaignProgress");if(progress&&!count.error){const n=count.count||0;progress.textContent=n>=100?"İlk 100 kişilik kampanya kontenjanı doldu.":String(n)+"/100 kişi kampanyaya katıldı · "+String(100-n)+" kişilik kontenjan kaldı."}}
function verifiedBadge(on){return on?'<span class="verifiedBadge" role="img" aria-label="Doğrulanmış hesap" title="Doğrulanmış hesap">✓</span>':""}
const TIKORA_FOUNDER_ID="20dc3e4d-4d5c-463b-95df-4d659bcda82e";
function founderBadge(id){return String(id||"")===TIKORA_FOUNDER_ID?'<span class="founderBadge" role="img" aria-label="A harfli TIKORA kurucu tacı" title="TIKORA Kurucusu"><svg viewBox="0 0 20 20" width="23px" height="23px" xmlns="http://www.w3.org/2000/svg"><path d="M2 6.5 6 10l4-7 4 7 4-3.5-1.5 9h-13zM4 17h12" fill="#d6a63d" stroke="#805817" stroke-linejoin="round"/><text x="10" y="14.2" text-anchor="middle" font-family="Arial,sans-serif" font-size="7.5" font-weight="900" fill="#38240a" stroke="none">A</text></svg></span>':""}
function media(p){if(!p.media_url)return "";if(p.media_type==="video")return `<video class="postMedia" controls playsinline preload="none" src="${esc(p.media_url)}" data-dblike="${p.id}"></video>`;if(p.media_type==="audio")return `<audio class="postMedia" controls preload="metadata" src="${esc(p.media_url)}"></audio>`;return `<img class="postMedia" loading="lazy" decoding="async" src="${esc(p.media_url)}" data-dblike="${p.id}">`}
function postCard(p){const avatar=p.profiles?.avatar_url?'<img class="avatarImg" loading="lazy" decoding="async" src="'+esc(p.profiles.avatar_url)+'">':'<div class="avatar">'+esc((p.profiles?.username||"?")[0].toUpperCase())+'</div>';const own=user&&p.user_id===user.id;return `<article class="post"><div class="postTop">${avatar}<button type="button" class="userLink" data-user="${p.user_id}">@${esc(p.profiles?.username||"kullanici")}</button>${verifiedBadge(p.profiles?.is_verified)}${founderBadge(p.user_id)}</div>${own?`<details class="postMore"><summary aria-label="Gönderi seçenekleri" title="Diğer seçenekler">⋮</summary><div class="postMoreMenu"><button type="button" data-edit-post="${p.id}">Düzenle</button><button type="button" data-archive-post="${p.id}">Arşivle</button><button type="button" data-delete-post="${p.id}">Sil</button></div></details>`:""}${media(p)}<div class="postText">${esc(p.caption||"")}</div><div class="postStats"><button data-likers="${p.id}"><b data-like-count="${p.id}">0</b> beğenme</button><button data-comments="${p.id}"><b data-comment-count="${p.id}">0</b> yorum</button></div><div class="postActions"><button data-like="${p.id}" aria-pressed="false">♡ Beğen</button><button class="postCommentButton" type="button" data-comments="${p.id}" aria-label="Yorum yap" title="Yorum yap"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 0 0-7.18 13.05L4 20.5l3.96-1.05A8.5 8.5 0 1 0 12 3.5Z"/><circle class="commentDots" cx="8.5" cy="12" r="1"/><circle class="commentDots" cx="12" cy="12" r="1"/><circle class="commentDots" cx="15.5" cy="12" r="1"/></svg></button><button data-share="${p.id}">↗ Paylaş</button><button data-save="${p.id}">☆ Kaydet</button>${!own?'<button data-report-post="'+p.id+'">Şikâyet et</button>':""}</div></article>`}
async function loadFeed(force=false){
 const feedModeKey=String(user?.id||"")+":"+(window.tikoraFeedMode||"forYou")+":"+String(!!userPrefs.following_only)+":"+String(!!userPrefs.hide_suggested_posts);
 if(!force&&$("feed")?.dataset.loaded==="1"&&loadState.feedCacheKey===feedModeKey&&Date.now()-loadState.feedLoadedAt<90000)return;
 if(loadState.feedPromise)return loadState.feedPromise;
 loadState.feedPromise=(async()=>{
  const mode=window.tikoraFeedMode||"forYou";
  const needsFollowing=mode==="following"||userPrefs.following_only||userPrefs.hide_suggested_posts;
  const requests=[
   client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)").order("created_at",{ascending:false}).limit(30),
   client.from("blocks").select("blocked_id").eq("blocker_id",user.id),
   needsFollowing?client.from("follows").select("following_id").eq("follower_id",user.id):Promise.resolve({data:[],error:null})
  ];
  const feed=$("feed");
  if(feed&&feed.dataset.loaded!=="1")feed.innerHTML='<p class="empty" role="status">Akış yükleniyor…</p>';
  let timeoutId;
  const timeout=new Promise((_,reject)=>{timeoutId=setTimeout(()=>reject(new Error("Akış sunucudan zamanında yanıt vermedi. İnternet bağlantını kontrol edip Yeniden dene.")),15000)});
  let results;
  try{results=await Promise.race([Promise.all(requests),timeout]);}
  finally{clearTimeout(timeoutId);}
  const [postsResult,blockedResult,followResult]=results;
  if(postsResult.error){$("feed").innerHTML=`<p class="empty">Akış yüklenemedi: ${esc(postsResult.error.message)}</p><button type="button" id="retryFeed">Yeniden dene</button>`;return}
  if(blockedResult.error){$("feed").innerHTML=`<p class="empty">Engelleme listesi yüklenemedi: ${esc(blockedResult.error.message)}</p>`;return}
  if(followResult.error){$("feed").innerHTML=`<p class="empty">Takip ettiklerin yüklenemedi: ${esc(followResult.error.message)}</p>`;return}
  const data=postsResult.data||[];
  const blockedIds=new Set((blockedResult.data||[]).map(x=>String(x.blocked_id)));
  const followedIds=needsFollowing?new Set((followResult.data||[]).map(x=>String(x.following_id))):null;
  const favoriteIds=new Set((userPrefs.favorite_ids||[]).map(String));
  posts=(data||[]).filter(p=>{
   const uid=String(p.user_id);
   if(userPrefs.archive_ids.includes(String(p.id))||userPrefs.muted_ids.includes(uid)||blockedIds.has(uid))return false;
   if(mode==="following")return followedIds?.has(uid)||uid===String(user.id);
   if(mode==="favorites")return favoriteIds.has(uid);
   return !followedIds||followedIds.has(uid)||uid===String(user.id);
  });
  posts.sort((a,b)=>{
   const af=favoriteIds.has(String(a.user_id))?1:0,bf=favoriteIds.has(String(b.user_id))?1:0;
   return bf-af||new Date(b.created_at)-new Date(a.created_at);
  });
  $("feed").innerHTML=posts.length?posts.map(postCard).join():'<p class="empty">'+(mode==="following"?"Henüz takip ettiğin hesaplardan gönderi yok.":mode==="favorites"?"Henüz favorilerine eklediğin hesap yok veya gönderi paylaşmamışlar.":"Henüz gönderi yok. İlk paylaşımı sen yap!")+'</p>';
  // Prioritize only the first visible feed images; keep the rest lazy to protect mobile bandwidth.
  let prioritizedImages=0;
  $("feed").querySelectorAll(".postMedia").forEach(image=>{
   if(image.tagName!=="IMG")return;
   if(prioritizedImages<2){
    image.loading="eager";
    image.setAttribute("fetchpriority",prioritizedImages===0?"high":"auto");
    prioritizedImages++;
   }else image.loading="lazy";
  });
  $("feed").dataset.loaded="1";
  const title=$("feedModeTitle");
  if(title)title.textContent=mode==="following"?"Takip ettiklerin":mode==="favorites"?"Favoriler":"Senin için";
  bindPostActions();
  loadState.feedCacheKey=feedModeKey;loadState.feedLoadedAt=Date.now();
  Promise.all([hydrateLikeStates(),hydrateSavedStates()]).catch(error=>console.warn("Akış sayaçları arka planda yüklenemedi",error));
 })().catch(error=>{
  console.error("TIKORA akış yükleme hatası:",error);
  const feed=$("feed");
  if(feed)feed.innerHTML='<p class="empty">Akış yüklenemedi: '+esc(error?.message||"Beklenmeyen bir hata oluştu")+'</p><button type="button" id="retryFeed">Yeniden dene</button>';
 }).finally(()=>loadState.feedPromise=null);
 return loadState.feedPromise;
}
async function hydrateLikeStates(){
 const buttons=[...document.querySelectorAll("[data-like]")];
 if(!user||!buttons.length)return;
 const ids=[...new Set(buttons.map(b=>b.dataset.like))].slice(0,50);
 let statsResult=await client.rpc("tikora_get_post_stats",{p_post_ids:ids});
 let stats=statsResult.data||[];
 if(statsResult.error){
  // Compatibility fallback until the accompanying SQL migration is installed.
  const [lr,cr]=await Promise.all([
   client.from("likes").select("post_id,user_id").in("post_id",ids),
   client.from("comments").select("post_id").in("post_id",ids)
  ]);
  if(lr.error||cr.error){console.warn("Beğeni durumları yüklenemedi",lr.error||cr.error);return}
  const counts={};
  (lr.data||[]).forEach(x=>{const id=String(x.post_id);if(!counts[id])counts[id]={post_id:id,like_count:0,comment_count:0,is_liked:false};counts[id].like_count++;if(String(x.user_id)===String(user.id))counts[id].is_liked=true});
  (cr.data||[]).forEach(x=>{const id=String(x.post_id);if(!counts[id])counts[id]={post_id:id,like_count:0,comment_count:0,is_liked:false};counts[id].comment_count++});
  stats=Object.values(counts);
 }
 const byId=new Map(stats.map(x=>[String(x.post_id),x]));
 buttons.forEach(b=>{const row=byId.get(String(b.dataset.like));const on=!!row?.is_liked;b.setAttribute("aria-pressed",String(on));b.classList.toggle("liked",on);b.textContent=on?"♥ Beğenildi":"♡ Beğen"});
 ids.forEach(id=>{const row=byId.get(String(id));document.querySelectorAll(`[data-like-count="${CSS.escape(String(id))}"]`).forEach(el=>el.textContent=row?.like_count||0);document.querySelectorAll(`[data-comment-count="${CSS.escape(String(id))}"]`).forEach(el=>el.textContent=row?.comment_count||0)});
}
async function hydratePostStats(ids){const [lr,cr]=await Promise.all([client.from("likes").select("post_id").in("post_id",ids),client.from("comments").select("post_id").in("post_id",ids)]);if(lr.error||cr.error)return;const lc={},cc={};(lr.data||[]).forEach(x=>lc[x.post_id]=(lc[x.post_id]||0)+1);(cr.data||[]).forEach(x=>cc[x.post_id]=(cc[x.post_id]||0)+1);ids.forEach(id=>{const l=document.querySelector(`[data-like-count="${CSS.escape(String(id))}"]`),c=document.querySelector(`[data-comment-count="${CSS.escape(String(id))}"]`);if(l)l.textContent=lc[id]||0;if(c)c.textContent=cc[id]||0})}
document.addEventListener("click",event=>{if(event.target.closest("#retryFeed")){const feed=$("feed");if(feed)feed.innerHTML="";loadFeed(true)}});
function bindPostActions(){document.querySelectorAll("[data-like]").forEach(b=>b.onclick=()=>toggleLike(b.dataset.like));document.querySelectorAll("[data-comments]").forEach(b=>b.onclick=()=>showComments(b.dataset.comments));document.querySelectorAll("[data-likers]").forEach(b=>b.onclick=()=>showLikers(b.dataset.likers));document.querySelectorAll("[data-share]").forEach(b=>b.onclick=()=>sharePost(b.dataset.share));
 document.querySelectorAll("[data-save]").forEach(b=>b.onclick=()=>savePost(b.dataset.save,b));document.querySelectorAll("[data-user]").forEach(b=>b.onclick=()=>openUser(b.dataset.user));document.querySelectorAll("[data-edit-post]").forEach(b=>b.onclick=()=>editPost(b.dataset.editPost));document.querySelectorAll("[data-archive-post]").forEach(b=>b.onclick=()=>archivePost(b.dataset.archivePost));document.querySelectorAll("[data-delete-post]").forEach(b=>b.onclick=()=>deletePost(b.dataset.deletePost));document.querySelectorAll("[data-report-post]").forEach(b=>b.onclick=()=>reportPost("post",b.dataset.reportPost));document.querySelectorAll("[data-dblike]").forEach(el=>{if(el.dataset.doubleBound)return;el.dataset.doubleBound="1";el.addEventListener("dblclick",e=>{if(e.target.closest("video")&&e.target.controls)return;e.preventDefault();doubleTapLike(el.dataset.dblike,el)});let lastTap=0;el.addEventListener("pointerup",e=>{if(e.pointerType!=="touch")return;const now=Date.now();if(now-lastTap<320){e.preventDefault();doubleTapLike(el.dataset.dblike,el);lastTap=0}else lastTap=now})})}
const doubleLikeGuard=new WeakMap();
function doubleTapLike(id,mediaEl){if(!user||!mediaEl)return;const now=Date.now(),last=doubleLikeGuard.get(mediaEl)||0;if(now-last<500)return;doubleLikeGuard.set(mediaEl,now);const post=mediaEl.closest(".post,.reel");if(post){let heart=post.querySelector(".doubleLikeHeart");if(!heart){heart=document.createElement("div");heart.className="doubleLikeHeart";heart.textContent="♥";post.appendChild(heart)}heart.classList.remove("show");void heart.offsetWidth;heart.classList.add("show");setTimeout(()=>heart.classList.remove("show"),850)}void toggleLike(id)}
async function editPost(id){const {data:p,error}=await client.from("posts").select("caption").eq("id",id).eq("user_id",user.id).maybeSingle();if(error||!p){safeErr(error||{message:"Gönderi bulunamadı"});return}const caption=prompt("Gönderi açıklamasını düzenle:",p.caption||"");if(caption===null)return;const r=await client.from("posts").update({caption}).eq("id",id).eq("user_id",user.id);if(r.error){safeErr(r.error);return}toast("Gönderi güncellendi");await loadFeed(true);if($("ownPosts"))loadProfile()}
async function deletePost(id){if(!confirm("Bu gönderiyi kalıcı olarak silmek istiyor musun?"))return;const {error}=await client.from("posts").delete().eq("id",id).eq("user_id",user.id);if(error){safeErr(error);return}toast("Gönderi silindi");await loadFeed(true);if($("ownPosts"))loadProfile()}
async function reportPost(kind,id){
 if(!user?.id)return;
 const typeChoice=prompt("Bildirim türü:\n1 - Genel şikâyet\n2 - Telif hakkı ihlali\n3 - Çocuk güvenliği\n4 - Cinsel içerik\n5 - Şiddet / nefret\n6 - Yasa dışı faaliyet","1");
 if(typeChoice===null)return;
 const reportTypes={"1":"general","2":"copyright","3":"child_safety","4":"sexual_content","5":"violence_hate","6":"illegal_activity"};
 const reportType=reportTypes[typeChoice.trim()];
 if(!reportType){toast("Geçerli bildirim türü seçilmedi.");return}
 const reason=prompt(reportType==="copyright"?"Telif ihlalinin açık açıklaması (hak sahibi olduğunu ve ihlali anlat):":"Şikâyet nedenini açıkça yaz:");
 if(!reason?.trim())return;
 const payload={reporter_id:user.id,reason:reason.trim(),report_type:reportType};
 if(kind==="user")payload.reported_user_id=id;else payload.post_id=id;
 if(reportType==="copyright"){
  const claimantEmail=prompt("Hak sahibinin iletişim e-postası:");
  if(!claimantEmail||!/^\\S+@\\S+\\.\\S+$/.test(claimantEmail.trim())){toast("Geçerli hak sahibi e-postası gerekli.");return}
  const workTitle=prompt("İhlal edildiği iddia edilen eser/film/müzik adı:");
  if(!workTitle?.trim()){toast("Eser adı gerekli.");return}
  const evidenceUrl=prompt("Hak sahipliği kanıtı veya yetkili kaynak bağlantısı (https:// ile başlamalı):");
  try{const parsed=new URL(evidenceUrl);if(parsed.protocol!=="https:")throw new Error("HTTPS gerekli");payload.evidence_url=parsed.toString()}catch{toast("Geçerli HTTPS kanıt bağlantısı gerekli.");return}
  payload.claimant_email=claimantEmail.trim();
  payload.work_title=workTitle.trim();
 }
 const {data:inserted,error}=await client.from("reports").insert(payload).select("id").single();
 if(error){safeErr(error);return}
 if(reportType==="copyright"&&kind==="post"){
  const result=await client.functions.invoke("tikora-play-scan",{body:{action:"quarantine-report",post_id:id,report_id:inserted.id}});
  if(result.error||!result.data?.ok){toast("Telif bildirimi kaydedildi; dosya karantinası doğrulanamadı. Yönetici incelemesi gerekiyor.");return}
  toast(result.data.status==="not_tikora_play_content"?"Telif bildirimi alındı.":"Telif bildirimi alındı. İçerik özel incelemeye alındı.");
  window.tikoraPlayController?.refresh().catch(()=>{});
  return;
 }
 toast("Şikâyetin alındı");
}
async function resetPassword(){let email=$("email").value.trim();if(!email.includes("@"))email=prompt("Şifre sıfırlama bağlantısı için kayıtlı e-posta adresini yaz:")?.trim()||"";if(!email||!email.includes("@")){toast("Geçerli e-posta adresini gir");return}const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin});if(error)safeErr(error);else toast("Şifre sıfırlama bağlantısı e-postana gönderildi")}
function syncSavedButtons(id,on){const key=String(id);document.querySelectorAll(`[data-save="${CSS.escape(key)}"]`).forEach(b=>{b.classList.toggle("saved",on);b.setAttribute("aria-pressed",String(on));b.textContent=on?"★ Kaydedildi":"☆ Kaydet"})}
async function hydrateSavedStates(){const buttons=[...document.querySelectorAll("[data-save]")];if(!user||!buttons.length)return;const ids=[...new Set(buttons.map(b=>String(b.dataset.save)))];const {data,error}=await client.from("saved_posts").select("post_id").eq("user_id",user.id).in("post_id",ids);if(error){console.warn("Kaydedilen gönderi durumları yüklenemedi",error);return}const saved=new Set((data||[]).map(x=>String(x.post_id)));ids.forEach(id=>syncSavedButtons(id,saved.has(id)))}
async function savePost(id,button){if(!user)return;const isSaved=!!button?.classList.contains("saved");const query=client.from("saved_posts");const result=isSaved?await query.delete().eq("user_id",user.id).eq("post_id",id):await query.upsert({user_id:user.id,post_id:id},{onConflict:"user_id,post_id"});if(result.error){safeErr(result.error);return}syncSavedButtons(id,!isSaved);toast(isSaved?"Kaydetme kaldırıldı":"Gönderi kaydedildi")}
const likeLocks=new Set();
function syncLikeButtons(id,on){const key=String(id),selector=`[data-like="${CSS.escape(key)}"]`;document.querySelectorAll(selector).forEach(b=>{b.setAttribute("aria-pressed",String(on));b.classList.toggle("liked",on);b.textContent=on?"♥ Beğenildi":"♡ Beğen"});}
function adjustLikeCounts(id,delta){const key=String(id),selector=`[data-like-count="${CSS.escape(key)}"]`;document.querySelectorAll(selector).forEach(el=>{el.textContent=String(Math.max(0,(Number(el.textContent)||0)+delta));});}
async function toggleLike(id){if(!user)return;const key=String(id);if(likeLocks.has(key))return;likeLocks.add(key);const buttons=[...document.querySelectorAll(`[data-like="${CSS.escape(key)}"]`)];const wasOn=buttons.some(b=>b.getAttribute("aria-pressed")==="true"),on=!wasOn;syncLikeButtons(key,on);adjustLikeCounts(key,on?1:-1);try{const r=on?await client.from("likes").insert({post_id:id,user_id:user.id}):await client.from("likes").delete().eq("post_id",id).eq("user_id",user.id);if(r.error)throw r.error;if(on){const post=posts.find(p=>String(p.id)===key)||window.tikoraViewedUserPosts?.find(p=>String(p.id)===key)||window.tikoraPlayController?.getState?.().videos?.find(p=>String(p.id)===key);if(post&&post.user_id!==user.id)client.from("notifications").insert({user_id:post.user_id,actor_id:user.id,type:"like",reference_id:id}).then(x=>{if(x.error)console.warn("Beğeni bildirimi kaydedilemedi",x.error.message)})}}catch(e){syncLikeButtons(key,wasOn);adjustLikeCounts(key,wasOn?1:-1);safeErr(e)}finally{likeLocks.delete(key)}}
async function loadProfilesForPeople(ids){
 const unique=[...new Set((ids||[]).filter(Boolean).map(String))];
 if(!unique.length)return {};
 const result=await client.from("profiles").select("id,username,avatar_url,is_verified").in("id",unique);
 if(result.error){console.warn("Kullanıcı profilleri yüklenemedi:",result.error.message);return {}}
 return Object.fromEntries((result.data||[]).map(p=>[String(p.id),p]));
}
async function showComments(id){
 const {data,error}=await client.from("comments").select("id,user_id,body,created_at").eq("post_id",id).order("created_at",{ascending:true});
 if(error){safeErr(error);return}
 const profilesById=await loadProfilesForPeople((data||[]).map(c=>c.user_id));
 const visible=(data||[]).filter(c=>{const words=(userPrefs.hidden_words||"").split(",").map(w=>w.trim().toLocaleLowerCase("tr")).filter(Boolean);return !userPrefs.comment_filter||!words.some(w=>String(c.body||"").toLocaleLowerCase("tr").includes(w))});
 const d=document.createElement("dialog");d.className="commentsDialog";
 d.innerHTML=`<div class="commentSheet"><div class="sheetHandle"></div><h2>Yorumlar</h2><div class="commentList">${visible.map(c=>{const p=profilesById[String(c.user_id)]||{};const name=p.username||"kullanıcı";return `<div class="commentRow"><div class="commentAvatar">${esc(name[0].toUpperCase())}</div><div><b>@${esc(name)}</b><p>${esc(c.body)}</p></div></div>`}).join("")||"<p class='empty'>Henüz yorum yok.</p>"}</div><div class="commentComposer"><textarea id="newComment" rows="1" placeholder="Yorum ekle..."></textarea><button type="button" id="sendComment">Paylaş</button></div></div>`;
 document.body.appendChild(d);d.showModal();
 d.addEventListener("click",event=>{if(event.target===d)d.close()});
 d.addEventListener("cancel",()=>d.close());
 d.querySelector("#sendComment").onclick=async()=>{const body=d.querySelector("#newComment").value.trim();if(!body)return;const r=await client.from("comments").insert({post_id:id,user_id:user.id,body});if(r.error){safeErr(r.error);return}const owner=posts.find(p=>String(p.id)===String(id))?.user_id;if(owner&&owner!==user.id)await client.from("notifications").insert({user_id:owner,actor_id:user.id,type:"comment",reference_id:id});d.close();toast("Yorum eklendi");await loadFeed(true)};
 d.addEventListener("close",()=>{stopStoryProgress();d.remove()});
}
async function showLikers(id){
 const {data,error}=await client.from("likes").select("user_id,created_at").eq("post_id",id).order("created_at",{ascending:false});
 if(error){safeErr(error);return}
 const profilesById=await loadProfilesForPeople((data||[]).map(x=>x.user_id));
 const d=document.createElement("dialog");d.className="likersDialog";
 d.innerHTML=`<h2>Beğenenler</h2><div class="likersList">${(data||[]).map(x=>{const p=profilesById[String(x.user_id)]||{};const name=p.username||"kullanıcı";return `<p class="likerRow"><span class="commentAvatar">${esc(name[0].toUpperCase())}</span><b>@${esc(name)}</b></p>`}).join("")||"<p class='empty'>Henüz beğeni yok.</p>"}</div><button id="closeLikers">Kapat</button>`;
 document.body.appendChild(d);d.showModal();d.querySelector("#closeLikers").onclick=()=>d.close();d.addEventListener("close",()=>d.remove());
}
async function sharePost(id){
 let p=posts.find(x=>String(x.id)===String(id));
 if(!p){
  const result=await client.from("posts").select("id,user_id,caption,media_url,media_type").eq("id",id).maybeSingle();
  if(result.error){safeErr(result.error);return}
  p=result.data;
 }
 if(!p){toast("Gönderi bulunamadı");return}
 const configured=String(cfg.publicAppUrl||"").trim();
 const base=configured?configured.replace(/\/$/,""):((window.location.hostname&&window.location.hostname!=="localhost"&&window.location.hostname!=="127.0.0.1")?window.location.origin+window.location.pathname:"");
 const postUrl=base?base+"?post="+encodeURIComponent(id):(p.media_url||"");
 if(!postUrl){toast("Bu gönderi için paylaşılabilir bağlantı bulunamadı");return}
 const data={title:"TIKORA gönderisi",text:(p.caption?String(p.caption)+"\n":"")+"TIKORA'da bu gönderiye göz at",url:postUrl,dialogTitle:"Gönderiyi paylaş"};
 try{
  if(typeof Share!=="undefined"&&Share?.share){await Share.share(data);return}
  if(navigator.share){await navigator.share({title:data.title,text:data.text,url:data.url});return}
  toast("Bu cihazda yerel paylaşım menüsü desteklenmiyor");
 }catch(error){
  if(error?.name!=="AbortError"&&!/cancel/i.test(String(error?.message||"")))toast("Paylaşım menüsü açılamadı: "+(error?.message||"Tekrar dene"));
 }
}

// TIKORA media editor: image adjustments are rendered into the uploaded image.
// Video filters are preview-only until a native video export pipeline is added.
function tikoraImageFilterCss(settings){
 const s=settings||{};
 const presets={original:"none",natural:"saturate(1.08) contrast(1.03)",vivid:"saturate(1.45) contrast(1.12)",cinema:"saturate(.82) contrast(1.22)",vintage:"sepia(.35) saturate(.85) contrast(1.08)",mono:"grayscale(1) contrast(1.12)",warm:"sepia(.18) saturate(1.2)",cool:"hue-rotate(12deg) saturate(1.08)",soft:"brightness(1.08) contrast(.9) saturate(.9)",portrait:"brightness(1.04) contrast(1.04) saturate(1.04)"};
 return [presets[s.preset]||"none",`brightness(${Number(s.brightness??100)}%)`,`contrast(${Number(s.contrast??100)}%)`,`saturate(${Number(s.saturation??100)}%)`,`blur(${Number(s.blur??0)}px)`].join(" ");
}
async function tikoraRenderImage(file,settings){
 if(!file||!file.type.startsWith("image/"))return file;
 const s=settings||{};const bitmap=await createImageBitmap(file);
 try{
  const maxSide=2560,scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d",{alpha:false});if(!ctx)throw new Error("Fotoğraf düzenleyici açılamadı");
  ctx.filter=tikoraImageFilterCss(s);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Düzenlenmiş fotoğraf oluşturulamadı")),file.type==="image/png"?"image/png":"image/jpeg",.88));
  const ext=blob.type==="image/png"?"png":"jpg";return new File([blob],(file.name||"tikora-photo").replace(/\.[^.]+$/,"")+`-tikora.${ext}`,{type:blob.type,lastModified:Date.now()});
 }finally{bitmap.close?.()}
}
async function tikoraRenderAvatar(file){
 if(!file||!["image/jpeg","image/png","image/webp"].includes(String(file.type||"").toLowerCase()))return file;
 const preserveAlpha=file.type==="image/png"||file.type==="image/webp";
 const bitmap=await createImageBitmap(file);
 try{
  const maxSide=640,scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d",{alpha:preserveAlpha});
  if(!ctx)throw new Error("Profil fotoğrafı düzenleyicisi açılamadı");
  if(!preserveAlpha){ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);}
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const outputType=preserveAlpha?"image/png":"image/jpeg";
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(
   value=>value?resolve(value):reject(new Error("Profil fotoğrafı küçültülemedi")),
   outputType,
   .84
  ));
  const extension=preserveAlpha?"png":"jpg";
  const name=(file.name||"tikora-avatar").replace(/\.[^.]+$/,"")+("-optimized."+extension);
  return new File([blob],name,{type:outputType,lastModified:Date.now()});
 }finally{bitmap.close?.()}
}
function tikoraEditorMarkup(prefix){
 return `<section class="tikoraMediaEditor" data-editor="${prefix}"><div class="tikoraEditorHeading"><b>Fotoğrafını düzenle</b><button type="button" data-editor-reset="${prefix}">Sıfırla</button></div><div class="tikoraFilterRow"><button type="button" data-filter="original" class="active"><span class="tikoraFilterThumb" data-preview-filter="original"></span><span class="tikoraFilterLabel">Orijinal</span></button><button type="button" data-filter="natural" class=""><span class="tikoraFilterThumb" data-preview-filter="natural"></span><span class="tikoraFilterLabel">Doğal</span></button><button type="button" data-filter="vivid" class=""><span class="tikoraFilterThumb" data-preview-filter="vivid"></span><span class="tikoraFilterLabel">Canlı</span></button><button type="button" data-filter="cinema" class=""><span class="tikoraFilterThumb" data-preview-filter="cinema"></span><span class="tikoraFilterLabel">Sinematik</span></button><button type="button" data-filter="vintage" class=""><span class="tikoraFilterThumb" data-preview-filter="vintage"></span><span class="tikoraFilterLabel">Vintage</span></button><button type="button" data-filter="mono" class=""><span class="tikoraFilterThumb" data-preview-filter="mono"></span><span class="tikoraFilterLabel">S/B</span></button><button type="button" data-filter="warm" class=""><span class="tikoraFilterThumb" data-preview-filter="warm"></span><span class="tikoraFilterLabel">Sıcak</span></button><button type="button" data-filter="cool" class=""><span class="tikoraFilterThumb" data-preview-filter="cool"></span><span class="tikoraFilterLabel">Soğuk</span></button><button type="button" data-filter="soft" class=""><span class="tikoraFilterThumb" data-preview-filter="soft"></span><span class="tikoraFilterLabel">Yumuşak</span></button><button type="button" data-filter="portrait" class=""><span class="tikoraFilterThumb" data-preview-filter="portrait"></span><span class="tikoraFilterLabel">Portre</span></button></div><div class="tikoraAdjustGrid"><label>Parlaklık <output data-out="brightness">100</output><input type="range" min="50" max="150" value="100" data-adjust="brightness"></label><label>Kontrast <output data-out="contrast">100</output><input type="range" min="50" max="150" value="100" data-adjust="contrast"></label><label>Doygunluk <output data-out="saturation">100</output><input type="range" min="0" max="200" value="100" data-adjust="saturation"></label><label>Bulanıklık <output data-out="blur">0</output><input type="range" min="0" max="8" value="0" data-adjust="blur"></label></div><small>Fotoğraf efektleri paylaşım dosyasına uygulanır. Video efektleri bu sürümde önizleme içindir.</small></section>`;
}
function tikoraBindMediaEditor(root,prefix,onChange){
 const box=root.querySelector(`[data-editor="${prefix}"]`);if(!box)return null;
 const state={preset:"original",brightness:100,contrast:100,saturation:100,blur:0};
 const update=()=>{onChange?.({...state});box.querySelectorAll("[data-out]").forEach(o=>o.textContent=state[o.dataset.out]);box.querySelectorAll("[data-filter]").forEach(b=>b.classList.toggle("active",b.dataset.filter===state.preset))};
 box.querySelectorAll("[data-filter]").forEach(b=>b.onclick=()=>{state.preset=b.dataset.filter;update()});
 box.querySelectorAll("[data-adjust]").forEach(i=>i.oninput=()=>{state[i.dataset.adjust]=Number(i.value);update()});
 box.querySelector("[data-editor-reset]").onclick=()=>{Object.assign(state,{preset:"original",brightness:100,contrast:100,saturation:100,blur:0});box.querySelectorAll("[data-adjust]").forEach(i=>i.value=state[i.dataset.adjust]);update()};
 update();return state;
}

function inspectTikoraPlayUpload(file,caption,kind,basis,rightsDetails,attribution){
 const flags=[];
 const text=[caption,rightsDetails,attribution,file?.name].filter(Boolean).join(" ").toLocaleLowerCase("tr-TR");
 const rules=[
  ["adult_or_explicit_terms",["porno","pornografi","çıplaklık","müstehcen","intikam pornosu","onlyfans leak"]],
  ["child_safety_terms",["çocuk istismarı","çocuk porn","child abuse","child sexual","minor nude"]],
  ["graphic_violence_terms",["işkence videosu","vahşet","infaz videosu","gore","torture","execution video"]],
  ["illegal_trade_terms",["uyuşturucu satışı","silah satışı","kaçak silah","drug sale","weapon sale"]],
  ["hate_or_extremism_terms",["terör propagandası","nefret propagandası","ırkçı propaganda","terror propaganda","hate propaganda"]]
 ];
 for(const [flag,terms] of rules){if(terms.some(term=>text.includes(term)))flags.push(flag);}
 if(basis!=="original")flags.push("third_party_rights_require_human_verification");
 if(["movie","series","cartoon","music","music_video","podcast","trailer"].includes(kind))flags.push("high_copyright_risk_category");
 if(file?.size>50*1024*1024)flags.push("large_media_review");
 return [...new Set(flags)];
}
async function uploadTikoraPlayMediaResumable(file,path){
 const {data,error}=await client.auth.getSession();
 if(error)throw error;
 const session=data?.session;
 if(!session?.access_token)throw new Error("Oturum süren dolmuş. Yeniden giriş yapıp tekrar dene.");
 const projectId=new URL(cfg.supabaseUrl).hostname.split(".")[0];
 const endpoint=`https://${projectId}.storage.supabase.co/storage/v1/upload/resumable`;
 return new Promise((resolve,reject)=>{
  const upload=new tus.Upload(file,{
   endpoint,
   retryDelays:[0,3000,5000,10000,20000],
   headers:{authorization:`Bearer ${session.access_token}`,apikey:cfg.supabaseAnonKey,"x-upsert":"false"},
   uploadDataDuringCreation:true,
   removeFingerprintOnSuccess:true,
   chunkSize:6*1024*1024,
   metadata:{bucketName:"tikora-play-quarantine",objectName:path,contentType:file.type||"application/octet-stream",cacheControl:"3600"},
   onError:reject,
   onProgress:(uploaded,total)=>{
    const status=$("postMsg");
    if(status)status.textContent="Yükleniyor: %"+Math.floor((uploaded/total)*100)+" · "+(uploaded/1024/1024).toFixed(1)+" / "+(total/1024/1024).toFixed(1)+" MB";
   },
   onSuccess:()=>resolve()
  });
  upload.findPreviousUploads().then(previous=>{
   if(previous.length)upload.resumeFromPreviousUpload(previous[0]);
   upload.start();
  }).catch(reject);
 });
}

async function publish(){
 let file=$("media").files[0],caption=$("caption").value.trim();
 const dialog=$("postDialog"),isPlay=dialog?.dataset.mode==="play";
 const kind=$("playContentKind")?.value||"video",basis=$("playRightsBasis")?.value||"";
 const rightsDetails=$("playRightsDetails")?.value.trim()||"",attribution=$("playAttribution")?.value.trim()||"",licenseUrl=$("playLicenseUrl")?.value.trim()||"";
 const evidenceFile=$("playRightsEvidence")?.files?.[0]||null;
 const autoFlags=isPlay?inspectTikoraPlayUpload(file,caption,kind,basis,rightsDetails,attribution):[];
 const initialRightsStatus="under_review";
 if(["reels","video","shorts"].includes(dialog?.dataset.mode)&&(!file||!file.type.startsWith("video/"))){toast("Video paylaşmak için bir video seç.");return}
 if(isPlay){
  if(!file){toast("Yüklemek için bir video veya ses dosyası seç.");return}
  if(!["video","shorts","movie","series","cartoon","music","music_video","podcast","trailer","documentary","sports","gaming","education","other"].includes(kind)){toast("İçerik türünü seç.");return}
  const audioKind=["music","podcast"].includes(kind);
  if(audioKind&&!file.type.startsWith("audio/")){toast("Bu içerik türü için ses dosyası seçmelisin.");return}
  if(!audioKind&&!file.type.startsWith("video/")){toast("Bu içerik türü için video dosyası seçmelisin.");return}
  if(!basis){toast("Telif kullanım hakkının dayanağını seç.");return}
  if(!$("playRightsAgree")?.checked){toast("Telif ve yayın izni beyanını onaylamalısın.");return}
  if(["authorized","creative_commons","public_domain"].includes(basis)&&!rightsDetails&&!licenseUrl){toast("İzin, lisans veya kamu malı kaynağı bilgisi eklemelisin.");return}
  if(basis==="authorized"&&!evidenceFile){toast("Yazılı yayın izni belgesini PDF veya görsel olarak eklemelisin.");return}
  if(evidenceFile&&evidenceFile.size>10*1024*1024){toast("Telif kanıt dosyası en fazla 10 MB olabilir.");return}
  if(evidenceFile&&!["application/pdf","image/jpeg","image/png","image/webp"].includes(evidenceFile.type)){toast("Telif kanıtı PDF, JPG, PNG veya WebP olmalı.");return}
  if(basis==="creative_commons"&&!licenseUrl){toast("Creative Commons lisans bağlantısını eklemelisin.");return}
 }
 if(userPrefs.daily_post_limit>0){const start=new Date();start.setHours(0,0,0,0);const count=await client.from("posts").select("id",{count:"exact",head:true}).eq("user_id",user.id).gte("created_at",start.toISOString());if(count.error){safeErr(count.error);return}if((count.count||0)>=userPrefs.daily_post_limit){toast("Günlük gönderi paylaşma sınırına ulaştın");return}}
 if(!file&&!caption){toast("Metin veya fotoğraf/video ekle.");return}
 if(file&&file.size>(isPlay?5*1024*1024*1024:100*1024*1024)){toast(isPlay?"TIKORA PLAY dosyaları en fazla 5 GB olabilir.":"Dosya en fazla 100 MB olabilir");return}
 let media_url=null,media_type=null,path=null,evidencePath=null,postId=null;
 try{
  if(file){
   if(file.type.startsWith("image/")){try{file=await tikoraRenderImage(file,window.__tikoraPostEditorState||{})}catch(e){safeErr(e);return}}
   if(file.size>(isPlay?5*1024*1024*1024:100*1024*1024)){toast(isPlay?"TIKORA PLAY dosyaları en fazla 5 GB olabilir.":"Dosya en fazla 100 MB olabilir");return}
   const ext=(file.name.split(".").pop()||"bin").toLowerCase();path=`${user.id}/${Date.now()}.${ext}`;
   if(isPlay)await uploadTikoraPlayMediaResumable(file,path);
   else{
    const up=await client.storage.from("media").upload(path,file,{upsert:false,contentType:file.type});
    if(up.error)throw up.error;
   }
   media_url=isPlay?("quarantine://"+path):client.storage.from("media").getPublicUrl(path).data.publicUrl;
   media_type=file.type.startsWith("audio/")?"audio":file.type.startsWith("video/")?"video":"image";
  }
  if(isPlay&&evidenceFile){
   const evidenceExt=(evidenceFile.name.split(".").pop()||"pdf").toLowerCase();
   evidencePath=user.id+"/"+Date.now()+"-rights."+evidenceExt;
   const evidenceUpload=await client.storage.from("tikora-rights-evidence").upload(evidencePath,evidenceFile,{upsert:false,contentType:evidenceFile.type});
   if(evidenceUpload.error)throw new Error("Telif belgesi güvenli alana yüklenemedi: "+evidenceUpload.error.message);
  }
  if(isPlay){
   const published=await client.rpc("tikora_publish_play_post",{
    p_caption:caption||null,p_media_url:media_url,p_media_type:media_type,
    p_content_kind:kind,p_rights_basis:basis,p_rights_details:rightsDetails||null,
    p_attribution:attribution||null,p_license_url:licenseUrl||null,
    p_status:initialRightsStatus,p_auto_flags:autoFlags,p_evidence_storage_path:evidencePath
   });
   if(published.error)throw new Error("TIKORA PLAY içeriği ve telif kaydı birlikte kaydedilemedi: "+published.error.message);
   postId=published.data;
   const scanResult=await client.functions.invoke("tikora-play-scan",{body:{post_id:postId,action:"scan"}});
   if(scanResult.error)console.warn("TIKORA PLAY taraması başlatılamadı; içerik yönetici incelemesinde kalacak:",scanResult.error.message);
  }else{
   const ins=await client.from("posts").insert({user_id:user.id,caption,media_url,media_type}).select("id").single();
   if(ins.error)throw ins.error;postId=ins.data.id;
  }
  dialog.close();$("caption").value="";$("media").value="";
  ["playRightsDetails","playAttribution","playLicenseUrl"].forEach(id=>{if($(id))$(id).value=""});
  if($("playRightsEvidence"))$("playRightsEvidence").value="";
  if($("playRightsAgree"))$("playRightsAgree").checked=false;
  toast(isPlay?"İçeriğin telif ve güvenlik kontrolü için incelemeye alındı; onaylanana kadar yalnızca sen görebilirsin.":"Gönderin paylaşıldı");
  loadFeed(true);loadVideos(true);window.tikoraPlayController?.refresh().catch(error=>console.warn("TIKORA PLAY yenilenemedi:",error));
 }catch(error){
  if(postId)await client.from("posts").delete().eq("id",postId).eq("user_id",user.id);
  if(path)await client.storage.from(isPlay?"tikora-play-quarantine":"media").remove([path]);
  if(evidencePath)await client.storage.from("tikora-rights-evidence").remove([evidencePath]);
  safeErr(error);
 }
}
function openTikoraVideoUpload(){
 if(!user){toast("İçerik yüklemek için önce giriş yap.");return}
 const dialog=$("postDialog"),media=$("media"),form=$("postForm");
 if(!dialog||!media||!form||dialog.open)return;
 dialog.dataset.mode="play";media.accept="video/*,audio/*";media.removeAttribute("capture");
 const heading=form.querySelector("h2"),intro=$("playUploadIntro"),picker=$("playUploadPicker"),caption=$("caption"),actions=form.querySelector(".actions"),rights=$("playUploadRights");
 if(heading)heading.textContent="TIKORA PLAY · İçerik yükle";
 if(intro)intro.hidden=false;if(picker)picker.hidden=false;if(rights)rights.hidden=true;
 if(caption){caption.placeholder="İçerik başlığı ve açıklaması";caption.hidden=true}media.hidden=true;if(actions)actions.hidden=true;
 const choose=button=>{
  const kind=button.dataset.playKind||"video";
  if($("playContentKind"))$("playContentKind").value=kind;
  dialog.dataset.mode="play";if(intro)intro.hidden=true;if(picker)picker.hidden=true;
  if(heading)heading.textContent="TIKORA PLAY · "+button.querySelector("b")?.textContent;
  if(caption)caption.hidden=false;media.hidden=false;if(actions)actions.hidden=false;if(rights)rights.hidden=false;
  media.accept=["music","podcast"].includes(kind)?"audio/*":"video/*";
  if($("playRightsEvidence"))$("playRightsEvidence").value="";
  media.click();
 };
 picker?.querySelectorAll("[data-play-kind]").forEach(button=>button.onclick=()=>choose(button));
 const liveChoice=$("playUploadLive");if(liveChoice)liveChoice.onclick=()=>{dialog.close();prepareTikoraLiveScreen()};
 dialog.addEventListener("close",()=>{
  delete dialog.dataset.mode;media.accept="image/*,video/*";media.removeAttribute("capture");
  if(heading)heading.textContent="Yeni gönderi";if(intro)intro.hidden=true;if(picker)picker.hidden=true;if(rights)rights.hidden=true;
  if(caption){caption.placeholder="Aklından neler geçiyor?";caption.hidden=false}
  if($("playRightsEvidence"))$("playRightsEvidence").value="";
  media.hidden=false;if(actions)actions.hidden=false;
 },{once:true});
 dialog.showModal();
}
async function loadVideos(force=false){if(!force&&$("videoFeed")?.dataset.loaded==="1"&&Date.now()-loadState.videoLoadedAt<90000)return;if(loadState.videoPromise)return loadState.videoPromise;loadState.videoPromise=(async()=>{let {data,error}=await client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)").eq("media_type","video").order("created_at",{ascending:false}).limit(20);if(error){$("videoFeed").innerHTML=`<p class="empty">${esc(error.message)}</p>`;return}$("videoFeed").innerHTML=(data||[]).filter(p=>!userPrefs.muted_ids.includes(String(p.user_id))&&!userPrefs.archive_ids.includes(String(p.id))).map(p=>`<article class="reel"><video controls playsinline preload="none" src="${esc(p.media_url)}"></video><p><b>@${esc(p.profiles?.username||"kullanici")}</b><br>${esc(p.caption||"")}<br><button data-like="${p.id}" aria-pressed="false">♡ Beğen</button> <button data-comments="${p.id}">Yorumlar</button></p></article>`).join("")||'<div class="empty" style="padding:28px 16px;text-align:center"><p style="margin:0 0 16px">Henüz video yok.</p><button id="emptyVideoUploadBtn" type="button" style="display:inline-flex!important;visibility:visible!important;opacity:1!important;align-items:center;justify-content:center;min-height:48px;padding:13px 22px;background:#35bd88;color:#062116;border:0;border-radius:12px;font-size:16px;font-weight:800">＋ Video paylaş</button></div>';$("videoFeed").querySelector("#emptyVideoUploadBtn")?.addEventListener("click",()=>{if(!user){toast("Önce giriş yap.");return}const dialog=$("postDialog"),media=$("media");if(!dialog||!media)return;dialog.dataset.mode="reels";media.accept="video/*";const heading=dialog.querySelector("h2");if(heading)heading.textContent="Video paylaş";if(!dialog.open)dialog.showModal();dialog.addEventListener("close",()=>{delete dialog.dataset.mode;media.accept="image/*,video/*";if(heading)heading.textContent="Yeni gönderi"},{once:true})});$("videoFeed").querySelectorAll("video").forEach(video=>video.addEventListener("ended",()=>{onTikoraReelCompleted().catch(error=>console.warn("Geçiş reklamı hatası:",error))}));bindPostActions();$("videoFeed").dataset.loaded="1";loadState.videoLoadedAt=Date.now();})().finally(()=>loadState.videoPromise=null);return loadState.videoPromise}
let searchTimer;
let searchRequestId=0;
$("search").addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(searchUsers,180)});
async function searchUsers(){
 const q=$("search").value.trim().replace(/^@/,"").replace(/^#/,"");
 const requestId=++searchRequestId;
 if(q.length<2){$("searchResults").innerHTML="";return}
 $("searchResults").innerHTML='<p class="empty">Kullanıcılar aranıyor…</p>';
 try{
  const safe=q.replace(/[,%()]/g," ").trim();
  const [byUsername,byName,postSearch]=await Promise.all([
   client.from("profiles").select("id,username,display_name,bio,avatar_url,is_verified,is_private").ilike("username",`%${safe}%`).limit(25),
   client.from("profiles").select("id,username,display_name,bio,avatar_url,is_verified,is_private").ilike("display_name",`%${safe}%`).limit(25),
   client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)").ilike("caption",`%${safe}%`).order("created_at",{ascending:false}).limit(12)
  ]);
  if(requestId!==searchRequestId)return;
  if(byUsername.error&&byName.error)throw byUsername.error;
  const profiles=[...(byUsername.data||[]),...(byName.data||[])];
  const unique=[...new Map(profiles.filter(p=>p.id!==user?.id).map(p=>[String(p.id),p])).values()]
   .sort((a,b)=>String(a.username||"").toLocaleLowerCase("tr").indexOf(safe.toLocaleLowerCase("tr"))-String(b.username||"").toLocaleLowerCase("tr").indexOf(safe.toLocaleLowerCase("tr")));
  const postHtml=(postSearch.data||[]).map(p=>postCard(p)).join("");
  const peopleHtml=unique.map(p=>{
   const name=p.username||"kullanici";
   const avatar=p.avatar_url
    ?'<img src="'+esc(p.avatar_url)+'" alt="'+esc(name)+'">'
    :'<span class="userResultAvatarFallback">'+esc(name.charAt(0).toUpperCase())+'</span>';
   return '<div class="card userResult"><button type="button" class="userResultAvatar" data-zoom-avatar="'+esc(p.avatar_url||"")+'" data-avatar-name="'+esc(name)+'" aria-label="'+esc(name)+' profil fotoğrafını büyüt">'+avatar+'</button><button type="button" class="userResultIdentity" data-profile="'+esc(p.id)+'"><b>@'+esc(name)+'</b><small>'+esc(p.display_name||"")+'</small></button><button type="button" data-follow="'+esc(p.id)+'" data-private="'+(p.is_private===true)+'">Takip et</button><button type="button" data-message="'+esc(p.id)+'">Mesaj</button></div>';
  }).join("");
  $("searchResults").innerHTML=peopleHtml+postHtml||'<p class="empty">Kullanıcı bulunamadı.</p>';
  const followBtns=[...$("searchResults").querySelectorAll("[data-follow]")];
  if(followBtns.length){
   const ids=followBtns.map(b=>b.dataset.follow);
   const [fr,rr]=await Promise.all([
    client.from("follows").select("following_id").eq("follower_id",user.id).in("following_id",ids),
    client.from("follow_requests").select("receiver_id").eq("sender_id",user.id).eq("status","pending").in("receiver_id",ids)
   ]);
   const followed=new Set((fr.data||[]).map(x=>String(x.following_id)));
   const pending=new Set((rr.data||[]).map(x=>String(x.receiver_id)));
   followBtns.forEach(b=>{
    const on=followed.has(String(b.dataset.follow)),wait=b.dataset.private==="true"&&pending.has(String(b.dataset.follow));
    b.textContent=on?"Takip ediliyor":wait?"İstek gönderildi":"Takip et";
    b.dataset.following=String(on);b.dataset.pending=String(wait);
   });
  }
  $("searchResults").querySelectorAll("[data-profile]").forEach(b=>b.onclick=()=>openUser(b.dataset.profile));
  $("searchResults").querySelectorAll("[data-zoom-avatar]").forEach(b=>b.onclick=event=>{event.preventDefault();event.stopPropagation();openProfileAvatarViewer(b.dataset.zoomAvatar,b.dataset.avatarName,b)});
  $("searchResults").querySelectorAll("[data-follow]").forEach(b=>b.onclick=()=>toggleFollow(b.dataset.follow));
  $("searchResults").querySelectorAll("[data-message]").forEach(b=>b.onclick=()=>openChat(b.dataset.message));
  bindPostActions();
 }catch(error){if(requestId===searchRequestId)$("searchResults").innerHTML='<p class="empty">Arama yapılamadı: '+esc(error.message||"Bilinmeyen hata")+'</p>'}
}
async function toggleFollow(id){
 if(!user||!id||id===user.id)return;
 const key=String(id),buttons=[...document.querySelectorAll(`[data-follow="${CSS.escape(key)}"],#followThis`)];
 buttons.forEach(b=>b.disabled=true);
 try{
  const [profileResult,followResult]=await Promise.all([
   client.from("profiles").select("is_private").eq("id",id).maybeSingle(),
   client.from("follows").select("id").eq("follower_id",user.id).eq("following_id",id).maybeSingle()
  ]);
  if(profileResult.error)throw profileResult.error;
  if(followResult.error)throw followResult.error;
  const isPrivate=profileResult.data?.is_private===true;
  let following=!!followResult.data,pending=false;
  if(following){
   const removed=await client.from("follows").delete().eq("follower_id",user.id).eq("following_id",id);
   if(removed.error)throw removed.error;
   following=false;
   toast("Takipten çıkıldı");
  }else{
   const requestResult=await client.from("follow_requests").select("id").eq("sender_id",user.id).eq("receiver_id",id).eq("status","pending").maybeSingle();
   if(requestResult.error)throw requestResult.error;
   if(isPrivate){
    if(requestResult.data){
     const cancelled=await client.rpc("cancel_follow_request",{p_request_id:requestResult.data.id});
     if(cancelled.error)throw cancelled.error;
     pending=false;toast("Takip isteği iptal edildi");
    }else{
     const created=await client.from("follow_requests").insert({sender_id:user.id,receiver_id:id}).select("id").single();
     if(created.error)throw created.error;
     pending=true;toast("Takip isteği gönderildi");
    }
   }else{
    if(requestResult.data){
     const cancelled=await client.rpc("cancel_follow_request",{p_request_id:requestResult.data.id});
     if(cancelled.error)throw cancelled.error;
    }
    const added=await client.from("follows").insert({follower_id:user.id,following_id:id});
    if(added.error)throw added.error;
    following=true;
    const notice=await client.from("notifications").insert({user_id:id,actor_id:user.id,type:"follow",reference_id:user.id});
    if(notice.error)console.warn("Takip bildirimi kaydedilemedi:",notice.error.message);
    toast("Takip edildi");
   }
  }
  const label=following?"Takip ediliyor":pending?"İstek gönderildi":"Takip et";
  buttons.forEach(b=>{b.textContent=label;b.dataset.following=String(following);b.dataset.pending=String(pending)});
  const profileButton=document.querySelector("#followThis");
  if(profileButton)profileButton.dataset.private=String(isPrivate);
 }catch(error){safeErr(error)}
 finally{buttons.forEach(b=>b.disabled=false)}
}
async function toggleBlockUser(id,isBlocked){
 if(!id||!user||id===user.id)return;
 if(isBlocked){const {error}=await client.from("blocks").delete().eq("blocker_id",user.id).eq("blocked_id",id);if(error){safeErr(error);return}toast("Engel kaldırıldı")}
 else{if(!confirm("Bu hesabı engellemek istiyor musun? Engellendiğinde sana mesaj gönderemez ve akışında görünmez."))return;const {error}=await client.from("blocks").insert({blocker_id:user.id,blocked_id:id});if(error){safeErr(error);return}if(activePeer===id){activePeer=null;if($("chatArea"))$("chatArea").innerHTML=""}toast("Hesap engellendi")}
 await openUser(id);
}
async function openUser(id){
 if(!id||!user)return;
 showScreen("explore",{preserveExplore:true});
 $("searchResults").innerHTML='<p class="empty">Profil açılıyor…</p>';
 const {data:p,error}=await client.from("profiles").select("id,username,display_name,bio,avatar_url,is_verified,is_private").eq("id",id).maybeSingle();
 if(error||!p){$("searchResults").innerHTML='<p class="empty">Profil bulunamadı.</p>';safeErr(error||{message:"Profil bulunamadı"});return}
 const [blockR,postsR,followersR,followingR,followR,requestR]=await Promise.all([
  client.from("blocks").select("id").eq("blocker_id",user.id).eq("blocked_id",id).maybeSingle(),
  client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)",{count:"exact"}).eq("user_id",id).order("created_at",{ascending:false}).limit(60),
  client.from("follows").select("follower_id",{count:"exact",head:true}).eq("following_id",id),
  client.from("follows").select("following_id",{count:"exact",head:true}).eq("follower_id",id),
  client.from("follows").select("id").eq("follower_id",user.id).eq("following_id",id).maybeSingle(),
  client.from("follow_requests").select("id").eq("sender_id",user.id).eq("receiver_id",id).eq("status","pending").maybeSingle()
 ]);
 if(blockR.error||postsR.error||followersR.error||followingR.error||followR.error||requestR.error){safeErr(blockR.error||postsR.error||followersR.error||followingR.error||followR.error||requestR.error);return}
 if(blockR.data){$("searchResults").innerHTML='<div class="card"><h2>@'+esc(p.username)+'</h2><p>Bu hesabı engelledin.</p><button id="blockThis" class="secondary">Engeli kaldır</button></div>';$("blockThis").onclick=()=>toggleBlockUser(id,true);return}
 const isFollowing=!!followR.data,isRequestPending=!!requestR.data,isPrivate=!!p.is_private&&!isFollowing&&id!==user.id,rows=isPrivate?[]:(postsR.data||[]);
 window.tikoraViewedUserPosts=rows;
 const username=p.username||"kullanici";
 const avatar=p.avatar_url
  ?'<button type="button" class="otherProfileAvatarButton" data-zoom-avatar="'+esc(p.avatar_url)+'" data-avatar-name="'+esc(username)+'" aria-label="Profil fotoğrafını büyüt"><img src="'+esc(p.avatar_url)+'" alt="'+esc(username)+' profil fotoğrafı"></button>'
  :'<div class="otherProfileAvatarFallback">'+esc(username.charAt(0).toUpperCase())+'</div>';
 const actions=id===user.id?'':'<button id="followThis" data-private="'+String(!!p.is_private)+'">'+(isFollowing?"Takip ediliyor":(isPrivate&&isRequestPending?"İstek gönderildi":"Takip et"))+'</button><button id="messageThis" class="secondary">Mesaj gönder</button><button id="blockThis" class="secondary">Hesabı engelle</button>';
 const postCount=Number.isFinite(postsR.count)?postsR.count:rows.length;
 const profileHead='<section class="otherProfile card"><div class="otherProfileHead">'+avatar+'<div><h2>@'+esc(username)+' '+verifiedBadge(p.is_verified)+founderBadge(p.id)+'</h2><b>'+esc(p.display_name||"")+'</b></div></div><p class="otherProfileBio">'+esc(p.bio||"")+'</p><div class="otherProfileStats"><button type="button" class="profileStatButton" data-public-posts><b>'+postCount+'</b><span>gönderi</span></button><button type="button" class="profileStatButton" data-public-people="followers" data-public-user="'+esc(id)+'"><b>'+(followersR.count||0)+'</b><span>takipçi</span></button><button type="button" class="profileStatButton" data-public-people="following" data-public-user="'+esc(id)+'"><b>'+(followingR.count||0)+'</b><span>takip</span></button></div><div class="otherProfileActions">'+actions+'</div></section>';
 const gridHtml=rows.map((post,index)=>{
  const mediaUrl=resolveProfileMediaUrl(post);
  if(!mediaUrl)return "";
  const video=String(post.media_type||"").toLowerCase().includes("video")||/\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl);
  const mediaHtml=video
   ?'<video muted playsinline preload="none" src="'+esc(mediaUrl)+'"></video><span class="publicProfileVideoMark">▶</span>'
   :'<img loading="'+(index<6?"eager":"lazy")+'" decoding="async" src="'+esc(mediaUrl)+'" alt="'+esc(post.caption||"Paylaşılan fotoğraf")+'">';
  return '<button type="button" class="publicProfileGridItem" data-public-post="'+esc(post.id)+'" aria-label="Gönderiyi aç">'+mediaHtml+'</button>';
 }).join("");
 $("searchResults").innerHTML=profileHead+(isPrivate?'<p class="empty publicProfilePrivate">Bu hesap gizli. Paylaşımlarını görmek için takip isteği gönder.</p>':(gridHtml?'<div id="publicProfileGrid" class="publicProfileGrid" aria-label="Kullanıcının paylaşımları">'+gridHtml+'</div>':'<p class="empty publicProfileEmpty">Henüz gönderi yok.</p>'));
 if($("followThis"))$("followThis").onclick=()=>toggleFollow(id);
 if($("messageThis"))$("messageThis").onclick=()=>openChat(id);
 if($("blockThis"))$("blockThis").onclick=()=>toggleBlockUser(id,false);
 const zoom=$("searchResults").querySelector("[data-zoom-avatar]");
 if(zoom)zoom.onclick=event=>{event.preventDefault();event.stopPropagation();openProfileAvatarViewer(zoom.dataset.zoomAvatar,zoom.dataset.avatarName,zoom)};
 $("searchResults").querySelectorAll("[data-public-people]").forEach(button=>button.onclick=()=>showProfilePeople(button.dataset.publicPeople,button.dataset.publicUser));
 $("searchResults").querySelector("[data-public-posts]")?.addEventListener("click",()=>{
  $("publicProfileGrid")?.scrollIntoView({behavior:"smooth",block:"start"});
 });
 $("searchResults").querySelectorAll("[data-public-post]").forEach(button=>button.onclick=()=>openPublicProfilePost(button.dataset.publicPost,rows));
}
function openPublicProfilePost(postId,profilePosts){
 const post=(profilePosts||[]).find(item=>String(item.id)===String(postId));
 if(!post)return;
 const dialog=document.createElement("dialog");
 dialog.className="profilePostDialog";
 dialog.innerHTML='<button type="button" class="profilePostClose" aria-label="Kapat">×</button>'+postCard(post);
 document.body.appendChild(dialog);
 dialog.showModal();
 dialog.querySelector(".profilePostClose").onclick=()=>dialog.close();
 dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close()});
 dialog.addEventListener("close",()=>dialog.remove());
 bindPostActions();
 hydrateLikeStates().catch(error=>console.warn("Profil gönderisi beğeni durumu yüklenemedi:",error));
}async function loadSettings(force=false){
 if(!force&&user?.id&&loadState.settingsCacheUserId===user.id&&Date.now()-loadState.settingsLoadedAt<45000){renderSettingsHub();return}
 renderSettingsHub();
 if(!user?.id){toast("Ayarlar için oturum bilgisi bulunamadı.");return}
 try{
  const {data,error}=await client.from("user_settings").select("*").eq("user_id",user.id).maybeSingle();
  if(error){console.warn("Ayar tercihleri yüklenemedi; ayarlar menüsü açık bırakıldı:",error);return}
  userPrefs.dark_mode=data?.dark_mode===true;
  applyUserPrefs();
  const privateAccount=$("privateAccount"),allowMessages=$("allowMessages"),notificationsEnabled=$("notificationsEnabled");
  if(privateAccount)privateAccount.checked=!!(data?.private_account||profile?.is_private);
  if(allowMessages)allowMessages.checked=data?.allow_messages!==false;
  if(notificationsEnabled)notificationsEnabled.checked=data?.notifications_enabled!==false;
  loadState.settingsCacheUserId=user.id;loadState.settingsLoadedAt=Date.now();
 }catch(error){console.warn("Ayarlar yüklenirken beklenmeyen hata; ayarlar menüsü açık bırakıldı:",error)}
}

function openProfileAvatarViewer(url,username,returnFocus){
 if(!url||document.querySelector(".profileAvatarViewer"))return;
 const overlay=document.createElement("div");
 overlay.className="profileAvatarViewer";
 overlay.setAttribute("role","dialog");
 overlay.setAttribute("aria-modal","true");
 overlay.setAttribute("aria-label",(username||"Kullanıcı")+" profil fotoğrafı");
 const close=document.createElement("button");
 close.type="button";close.className="profileAvatarViewerClose";
 close.setAttribute("aria-label","Kapat");close.textContent="×";
 const image=document.createElement("img");
 image.src=url;image.alt=(username||"Kullanıcı")+" profil fotoğrafı";
 overlay.append(close,image);
 const dismiss=event=>{
  if(event){event.preventDefault();event.stopPropagation();}
  if(!overlay.isConnected)return;
  overlay.remove();
  document.body.classList.remove("tikora-avatar-viewer-open");
  const target=returnFocus&&returnFocus.isConnected?returnFocus:document.querySelector("#myProfile .profileAvatar");
  target?.focus?.({preventScroll:true});
 };
 overlay.addEventListener("click",event=>{
  if(event.target===close||event.target===overlay){dismiss(event);return}
  event.preventDefault();
  event.stopPropagation();
 },true);
 ["pointerdown","pointerup","touchstart","touchend"].forEach(type=>{
  overlay.addEventListener(type,event=>event.stopPropagation(),{capture:true,passive:true});
 });
 overlay.addEventListener("keydown",event=>{
  if(event.key==="Escape"){dismiss(event);return}
  if(event.key==="Tab"){event.preventDefault();close.focus()}
 },true);
 document.body.appendChild(overlay);
 document.body.classList.add("tikora-avatar-viewer-open");
 close.focus({preventScroll:true});
}async function loadProfile(){
 if(!user?.id){toast("Profil için oturum bilgisi bulunamadı.");return}
 if($("myProfile")?.dataset.loaded==="1"&&loadState.profileCacheUserId===user.id&&Date.now()-loadState.profileLoadedAt<90000)return;
 const profileBox=$("myProfile");if(profileBox&&!profileBox.querySelector(".instagramProfile"))profileBox.innerHTML='<div class="profileGridEmpty"><b>Profil yükleniyor…</b></div>';
 const [profileR,mineR]=await Promise.all([
  client.from("profiles").select("id,username,is_private,avatar_url,display_name,bio,is_verified").eq("id",user.id).maybeSingle(),
  client.from("posts").select("id,user_id,media_url,media_type,caption,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(60)
 ]);
 const countsPromise=Promise.all([
  client.from("follows").select("follower_id",{count:"exact",head:true}).eq("following_id",user.id),
  client.from("follows").select("following_id",{count:"exact",head:true}).eq("follower_id",user.id)
 ]);
 if(profileR.error){safeErr(profileR.error);return}
 profile=profileR.data;
 const data=profileR.data||{};
 const username=data.username||user.user_metadata?.username||user.email?.split("@")[0]||"kullanici";
 const ownRows=mineR.data||[];
 const archiveIds=Array.isArray(userPrefs.archive_ids)?userPrefs.archive_ids.map(String):[];
 const visibleOwnRows=ownRows.filter(p=>p&&resolveProfileMediaUrl(p)&&!archiveIds.includes(String(p.id)));
 const avatarUrl=data.avatar_url||visibleOwnRows[0]?.media_url||null;
 renderTopIdentity(username,!!data.is_private);
 const avatar=avatarUrl?'<img class="profileAvatar" src="'+esc(avatarUrl)+'" alt="Profil fotoğrafı">':'<div class="profileAvatar profileAvatarFallback">'+esc(username.charAt(0).toUpperCase())+'</div>';
 $("myProfile").innerHTML='<div class="instagramProfile"><div class="profileSummary"><div class="profileAvatarWrap">'+avatar+'</div><div class="profileStats"><button id="profilePostsStat" class="profileStatButton"><b>'+visibleOwnRows.length+'</b><span>gönderi</span></button><button id="profileFollowersStat" class="profileStatButton"><b>'+0+'</b><span>takipçi</span></button><button id="profileFollowingStat" class="profileStatButton"><b>'+0+'</b><span>takip</span></button></div></div><div class="profileBio"><b>'+esc(data.display_name||username)+'</b>'+verifiedBadge(data.is_verified)+founderBadge(user.id)+(data.bio?'<p>'+esc(data.bio).replace(/\n/g,"<br>")+'</p>':"")+'</div><div class="profileHandlePills"><span>@ '+esc(username)+'</span></div><div class="profileActionButtons"><button id="editProfile">Profili düzenle</button><button id="shareProfile">Profili paylaş</button><button id="suggestPeople">♙+</button><button id="tikoraPlayOpen" type="button" aria-label="TIKORA PLAY"><span>▶</span><b>TIKORA<br>PLAY</b></button></div><button id="profileInsights" class="profileInsightsButton" type="button">▥ İstatistikler</button><div class="profileTabs"><button data-profile-tab="grid">▦</button><button data-profile-tab="reels">▷</button><button data-profile-tab="reposts">↻</button><button data-profile-tab="tagged">♙</button></div></div>';
 if(avatarUrl){const avatarImage=$("myProfile").querySelector(".profileAvatar");if(avatarImage){avatarImage.style.cursor="zoom-in";avatarImage.setAttribute("role","button");avatarImage.setAttribute("tabindex","0");avatarImage.setAttribute("aria-label","Profil fotoğrafını büyüt");const openAvatar=()=>openProfileAvatarViewer(avatarUrl,username);avatarImage.addEventListener("click",openAvatar);avatarImage.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openAvatar()}})}}
 const profileGrid=document.createElement("div");
 profileGrid.id="ownPosts";profileGrid.className="profilePostGrid";profileGrid.setAttribute("aria-label","Paylaşılan fotoğraflar");
 profileGrid.style.cssText="display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:2px!important;width:100%!important;min-height:124px!important;height:auto!important;margin:0!important;padding:0!important;visibility:visible!important;opacity:1!important;align-content:start!important;overflow:visible!important;";
 const previousGrid=$("ownPosts");
 if(previousGrid)previousGrid.remove();
 const profileRoot=$("myProfile");
 const profileHeader=profileRoot?.querySelector(".instagramProfile");
 const profileTabs=profileHeader?.querySelector(".profileTabs");
 if(profileHeader&&profileTabs)profileTabs.insertAdjacentElement("afterend",profileGrid);
 else if(profileRoot)profileRoot.appendChild(profileGrid);
 else $("profile")?.appendChild(profileGrid);

 const logoutButton=$("logout");if(logoutButton)logoutButton.onclick=performTikoraLogout;
 $("editProfile").onclick=editProfile;
 $("shareProfile").onclick=async()=>{const link=location.origin+"/#profile";try{if(navigator.share)await navigator.share({title:"TIKORA",url:link});else{await navigator.clipboard.writeText(link);toast("Profil bağlantısı kopyalandı")}}catch(e){}};
 $("suggestPeople").onclick=()=>openSuggestedPeople();
 $("tikoraPlayOpen").onclick=()=>showScreen("tikoraPlay");
 $("profileInsights").onclick=()=>openProfileStatistics(visibleOwnRows);
 $("profilePostsStat").onclick=()=>{renderProfileGrid("grid");$("ownPosts")?.scrollIntoView({behavior:"smooth",block:"start"})};
 $("profileFollowersStat").onclick=()=>showProfilePeople("followers");
 $("profileFollowingStat").onclick=()=>showProfilePeople("following");
 window.tikoraProfilePosts=visibleOwnRows;window.tikoraProfileReposts=[];window.tikoraProfileTagged=[];
 document.querySelectorAll("[data-profile-tab]").forEach(b=>{b.type="button";b.onclick=()=>{const tab=b.dataset.profileTab;if(tab==="reposts"||tab==="tagged")loadProfileExtraTabs().then(()=>renderProfileGrid(tab));else renderProfileGrid(tab)}});
 renderProfileGrid("grid");
 countsPromise.then(([followersR,followingR])=>{
  if(user?.id!==data.id&&user?.id!==profileR.data?.id)return;
  const followersCount=$("profileFollowersStat")?.querySelector("b");
  const followingCount=$("profileFollowingStat")?.querySelector("b");
  if(followersCount)followersCount.textContent=String(followersR.count||0);
  if(followingCount)followingCount.textContent=String(followingR.count||0);
 }).catch(error=>console.warn("Profil istatistikleri yüklenemedi:",error));
 if(mineR.error){$("ownPosts").innerHTML='<div class="profileGridEmpty">Gönderiler yüklenemedi: '+esc(mineR.error.message)+'</div>';return}
 requestAnimationFrame(()=>renderProfileGrid("grid"));
 $("myProfile").dataset.loaded="1";loadState.profileCacheUserId=user.id;loadState.profileLoadedAt=Date.now();
}
async function openProfileStatistics(ownPosts=[]){
 if(!user?.id)return;
 const d=settingsDialog("İstatistikler"),body=d.querySelector(".settingsDetailBody");
 const loading=document.createElement("p");loading.className="settingsInfo";loading.textContent="İstatistiklerin yükleniyor…";body.appendChild(loading);
 try{
  const postIds=(ownPosts||[]).map(p=>p.id).filter(Boolean);
  const [followersR,followingR,likesR,commentsR]=await Promise.all([
   client.from("follows").select("follower_id",{count:"exact",head:true}).eq("following_id",user.id),
   client.from("follows").select("following_id",{count:"exact",head:true}).eq("follower_id",user.id),
   postIds.length?client.from("likes").select("id",{count:"exact",head:true}).in("post_id",postIds):Promise.resolve({count:0,error:null}),
   postIds.length?client.from("comments").select("id",{count:"exact",head:true}).in("post_id",postIds):Promise.resolve({count:0,error:null})
  ]);
  const failed=[followersR,followingR,likesR,commentsR].find(r=>r?.error);
  if(failed)throw failed.error;
  loading.remove();
  const rows=[
   ["Gönderi",postIds.length],
   ["Takipçi",followersR.count||0],
   ["Takip",followingR.count||0],
   ["Gönderilerine gelen beğeni",likesR.count||0],
   ["Gönderilerine gelen yorum",commentsR.count||0]
  ];
  const summary=document.createElement("div");summary.className="profileInsightsGrid";
  rows.forEach(([label,value])=>{
   const item=document.createElement("div");item.className="profileInsightsItem";
   const number=document.createElement("b");number.textContent=String(value);
   const caption=document.createElement("span");caption.textContent=label;
   item.append(number,caption);summary.appendChild(item);
  });
  body.appendChild(summary);
  const note=document.createElement("p");note.className="settingsInfo";note.textContent="Bu değerler mevcut gönderi, beğeni, yorum ve takip kayıtlarından hesaplanır. Profil görüntülenme sayısı bu sürümde kaydedilmediği için gösterilmez.";body.appendChild(note);
 }catch(error){
  loading.textContent="İstatistikler yüklenemedi: "+(error?.message||"Bilinmeyen hata");
 }
}
async function loadProfileExtraTabs(){
 const [sharesR,tagsR]=await Promise.all([
  client.from("post_shares").select("post_id,created_at").eq("user_id",user.id).order("created_at",{ascending:false}),
  client.from("post_tags").select("post_id,created_at").eq("tagged_user_id",user.id).order("created_at",{ascending:false})
 ]);
 const fetchByIds=async(ids)=>{if(!ids.length)return[];const q=await client.from("posts").select("*").in("id",ids);if(q.error){console.warn("Profil sekmesi yüklenemedi:",q.error);return[]}const byId=new Map((q.data||[]).map(p=>[String(p.id),p]));return ids.map(id=>byId.get(String(id))).filter(p=>p&&p.media_url)};
 if(!sharesR.error){const ids=[...new Set((sharesR.data||[]).map(x=>x.post_id).filter(Boolean))];window.tikoraProfileReposts=await fetchByIds(ids)}
 else console.warn("Yeniden paylaşımlar alınamadı:",sharesR.error);
 if(!tagsR.error){const ids=[...new Set((tagsR.data||[]).map(x=>x.post_id).filter(Boolean))];window.tikoraProfileTagged=await fetchByIds(ids)}
 else console.warn("Etiketler alınamadı:",tagsR.error);
}
function showProfilePeople(kind,targetUserId){
 const ownerId=targetUserId||user?.id;
 if(!ownerId)return;
 const field=kind==="followers"?"follower_id":"following_id";
 const other=kind==="followers"?"following_id":"follower_id";
 const title=kind==="followers"?"Takipçiler":"Takip edilenler";
 const load=async()=>{
  const r=await client.from("follows").select(field).eq(other,ownerId);
  if(r.error){safeErr(r.error);return}
  const ids=[...new Set((r.data||[]).map(x=>x[field]).filter(Boolean).map(String))];
  const d=document.createElement("dialog");d.className="profilePeopleDialog";
  d.innerHTML='<h3>'+title+'</h3><button type="button" class="profilePeopleClose">Kapat</button><div class="profilePeopleList"></div>';
  document.body.appendChild(d);
  const list=d.querySelector(".profilePeopleList");
  if(!ids.length)list.innerHTML='<p>Henüz kimse yok.</p>';
  else{
   const p=await client.from("profiles").select("id,username,display_name,avatar_url").in("id",ids);
   if(p.error)list.textContent=p.error.message;
   else list.innerHTML=(p.data||[]).map(x=>'<button type="button" class="profilePersonRow" data-person="'+esc(x.id)+'">'+(x.avatar_url?'<img src="'+esc(x.avatar_url)+'" alt="">':'<span class="profilePersonFallback">'+esc((x.username||"?")[0].toUpperCase())+'</span>')+'<span><b>@'+esc(x.username||"kullanici")+'</b><small>'+esc(x.display_name||"")+'</small></span></button>').join("");
   list.querySelectorAll("[data-person]").forEach(button=>button.onclick=()=>{
    const personId=button.dataset.person;
    d.close();
    d.remove();
    if(String(personId)===String(user?.id))showScreen("profile");
    else openUser(personId);
   });
  }
  d.querySelector(".profilePeopleClose").onclick=()=>d.close();
  d.addEventListener("click",event=>{if(event.target===d)d.close()});
  d.addEventListener("close",()=>d.remove());
  d.showModal();
 };
 load();
}async function openSuggestedPeople(){
 if(!user?.id){toast("Öneriler için önce giriş yapmalısın.");return}
 const d=document.createElement("dialog");d.className="settingsDetailDialog suggestedPeopleDialog";
 d.innerHTML='<div class="settingsDetailHead"><button type="button" data-close aria-label="Geri">‹</button><b>Tanıyor olabileceğin kişiler</b></div><div class="settingsDetailBody"><p class="settingsInfo">Takip edebileceğin TIKORA hesapları</p><div class="suggestedPeopleList"><p class="settingsInfo">Kişiler yükleniyor…</p></div></div>';
 document.body.appendChild(d);d.showModal();d.querySelector("[data-close]").onclick=()=>d.close();d.addEventListener("close",()=>d.remove());
 const list=d.querySelector(".suggestedPeopleList");
 try{
  const [followingR,blockedR,blockedByR,peopleR]=await Promise.all([
   client.from("follows").select("following_id").eq("follower_id",user.id),
   client.from("blocks").select("blocked_id").eq("blocker_id",user.id),
   client.from("blocks").select("blocker_id").eq("blocked_id",user.id),
   client.from("profiles").select("id,username,display_name,avatar_url,is_verified").neq("id",user.id).limit(80)
  ]);
  const failed=[followingR,blockedR,blockedByR,peopleR].find(x=>x.error);if(failed)throw failed.error;
  const excluded=new Set([user.id,...(followingR.data||[]).map(x=>x.following_id),...(blockedR.data||[]).map(x=>x.blocked_id),...(blockedByR.data||[]).map(x=>x.blocker_id)]);
  const people=(peopleR.data||[]).filter(p=>p?.id&&!excluded.has(p.id));
  if(!people.length){list.innerHTML='<p class="settingsInfo">Şu anda önerilebilecek yeni hesap bulunamadı.</p>';return}
  list.innerHTML=people.map(p=>'<div class="suggestedPersonRow"><span class="suggestedPersonAvatar">'+(p.avatar_url?'<img src="'+esc(p.avatar_url)+'" alt="">':esc((p.username||"?").charAt(0).toUpperCase()))+'</span><span class="suggestedPersonIdentity"><b>@'+esc(p.username||"kullanıcı")+'</b><small>'+esc(p.display_name||"")+'</small></span>'+verifiedBadge(p.is_verified)+'<button type="button" class="suggestedFollowButton" data-follow-person="'+esc(p.id)+'">Takip et</button></div>').join("");
  list.querySelectorAll("[data-follow-person]").forEach(button=>button.onclick=async()=>{
   const id=button.dataset.followPerson;button.disabled=true;
   const result=await client.from("follows").insert({follower_id:user.id,following_id:id});
   if(result.error){button.disabled=false;if(result.error.code==="23505"){button.textContent="Takip ediliyor";return}safeErr(result.error);return}
   button.textContent="Takip ediliyor";button.classList.add("isFollowing");toast("Hesap takip edildi");
  });
 }catch(error){console.error("Kişi önerileri yüklenemedi:",error);list.innerHTML='<p class="settingsInfo">Kişi önerileri yüklenemedi: '+esc(error?.message||"Bağlantını kontrol et")+'</p>'}
}
function resolveProfileMediaUrl(post){
 const raw=String(post?.media_url||post?.image_url||post?.file_url||post?.storage_path||"").trim();
 if(!raw)return "";
 if(/^https?:\/\//i.test(raw))return raw;
 try{
  const path=raw.replace(/^\/+/,"").replace(/^media\//,"");
  return client.storage.from("media").getPublicUrl(path).data.publicUrl||"";
 }catch(error){console.warn("Profil medya yolu çözümlenemedi:",error);return ""}
}
function renderProfileGrid(tab){
 const all=Array.isArray(window.tikoraProfilePosts)?window.tikoraProfilePosts:[];
 let rows=all;
 if(tab==="reels")rows=all.filter(p=>String(p.media_type||"").toLowerCase().includes("video")||/\.(mp4|webm|mov)(\?|$)/i.test(p.media_url||""));
 if(tab==="reposts")rows=Array.isArray(window.tikoraProfileReposts)?window.tikoraProfileReposts:[];
 if(tab==="tagged")rows=Array.isArray(window.tikoraProfileTagged)?window.tikoraProfileTagged:[];
 document.querySelectorAll("[data-profile-tab]").forEach(b=>{const active=b.dataset.profileTab===tab;b.classList.toggle("active",active);b.setAttribute("aria-selected",String(active));});
 const grid=$("ownPosts");if(!grid)return;
 grid.className="profilePostGrid";grid.hidden=false;
 grid.style.cssText="display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:2px!important;width:100%!important;min-height:190px!important;height:auto!important;visibility:visible!important;opacity:1!important;overflow:visible!important;margin:0!important;padding:0!important;";
 grid.replaceChildren();
 const visibleRows=rows.filter(p=>p&&resolveProfileMediaUrl(p));grid.dataset.loadedCount=String(visibleRows.length);
 if(!visibleRows.length){const empty=document.createElement("div");empty.className="profileGridEmpty";const title=document.createElement("b");title.textContent=tab==="grid"?"Henüz gönderi yok":tab==="reels"?"Henüz Reels yok":tab==="reposts"?"Henüz yeniden paylaşım yok":"Henüz etiketlendiğin gönderi yok";empty.appendChild(title);grid.appendChild(empty);return;}
 visibleRows.forEach((post,index)=>{
  const mediaUrl=resolveProfileMediaUrl(post),item=document.createElement("button");item.type="button";item.className="profileGridItem";item.dataset.profilePost=String(post.id||"");item.setAttribute("aria-label","Gönderiyi aç");
  item.style.cssText="display:block!important;position:relative!important;width:100%!important;aspect-ratio:1/1!important;min-width:0!important;min-height:0!important;padding:0!important;margin:0!important;overflow:hidden!important;border:0!important;border-radius:0!important;background:#eee!important;";
  const isVideo=String(post.media_type||"").toLowerCase().includes("video")||/\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl);
  if(isVideo){const video=document.createElement("video");video.muted=true;video.playsInline=true;video.preload="none";video.src=mediaUrl;video.style.cssText="display:block!important;width:100%!important;height:100%!important;object-fit:cover!important;";item.appendChild(video);const play=document.createElement("span");play.className="profileGridVideo";play.textContent="▶";item.appendChild(play);}
  else{const img=document.createElement("img");img.loading=index<6?"eager":"lazy";img.decoding="async";img.referrerPolicy="no-referrer";img.alt=post.caption||"Paylaşılan fotoğraf";img.src=mediaUrl;img.style.cssText="display:block!important;width:100%!important;height:100%!important;min-height:100%!important;object-fit:cover!important;visibility:visible!important;opacity:1!important;";img.addEventListener("error",()=>{item.classList.add("mediaLoadFailed");item.title="Fotoğraf yüklenemedi";});item.appendChild(img);}
  item.addEventListener("click",()=>openProfilePost(post.id));grid.appendChild(item);
 });
}
async function openProfilePost(id){
 const pools=[window.tikoraProfilePosts||[],window.tikoraProfileReposts||[],window.tikoraProfileTagged||[]];
 const p=pools.flat().find(x=>String(x.id)===String(id));if(!p)return;
 const d=document.createElement("dialog");d.className="profilePostDialog";
 d.innerHTML='<button type="button" class="profilePostClose" aria-label="Kapat">×</button>'+postCard(p)+'<div class="profilePostExtraActions"><button type="button" id="profileRepostBtn">↻ Yeniden paylaş</button>'+(String(p.user_id)===String(user.id)?'<button type="button" id="profileTagBtn">Kişi etiketle</button>':'')+'</div>';
 document.body.appendChild(d);d.showModal();
 d.querySelector(".profilePostClose").onclick=()=>d.close();d.addEventListener("click",e=>{if(e.target===d)d.close()});
 d.querySelector("#profileRepostBtn").onclick=()=>repostProfilePost(p.id,d);
 const tagButton=d.querySelector("#profileTagBtn");if(tagButton)tagButton.onclick=()=>tagProfilePost(p.id,d);
 bindPostActions();await hydrateLikeStates();d.addEventListener("close",()=>d.remove());
}
async function repostProfilePost(postId,dialog){
 const existing=await client.from("post_shares").select("id").eq("post_id",postId).eq("user_id",user.id).maybeSingle();
 if(existing.error){safeErr(existing.error);return}
 if(existing.data){const del=await client.from("post_shares").delete().eq("id",existing.data.id);if(del.error){safeErr(del.error);return}toast("Yeniden paylaşım kaldırıldı")}
 else{const ins=await client.from("post_shares").insert({post_id:postId,user_id:user.id});if(ins.error){safeErr(ins.error);return}toast("Gönderi yeniden paylaşıldı")}
 if(dialog?.isConnected)dialog.close();loadProfile();
}
async function tagProfilePost(postId,dialog){
 const handle=prompt("Etiketlemek istediğin kişinin kullanıcı adını yaz (@ olmadan):");if(!handle)return;
 const username=handle.trim().replace(/^@/,"");if(!username)return;
 const person=await client.from("profiles").select("id,username").ilike("username",username).maybeSingle();
 if(person.error||!person.data){toast("Kullanıcı bulunamadı");return}
 if(String(person.data.id)===String(user.id)){toast("Kendini etiketleyemezsin");return}
 const ins=await client.from("post_tags").upsert({post_id:postId,tagged_user_id:person.data.id,tagged_by:user.id},{onConflict:"post_id,tagged_user_id"});
 if(ins.error){safeErr(ins.error);return}
 toast("@"+person.data.username+" gönderide etiketlendi");if(dialog?.isConnected)dialog.close();
}
function editProfile(){const d=document.createElement("dialog");d.innerHTML=`<form method="dialog"><h2>Profili düzenle</h2><input id="displayName" value="${esc(profile?.display_name||"")}" placeholder="Görünen ad"><textarea id="bioText" placeholder="Biyografi">${esc(profile?.bio||"")}</textarea><label>Profil fotoğrafı <input id="avatarFile" type="file" accept="image/*"></label><div class="actions"><button value="cancel">Vazgeç</button><button type="button" id="saveProfile">Kaydet</button></div></form>`;document.body.appendChild(d);d.showModal();const save=d.querySelector("#saveProfile");save.onclick=async()=>{save.disabled=true;save.textContent="Kaydediliyor…";try{const patch={display_name:d.querySelector("#displayName").value.trim(),bio:d.querySelector("#bioText").value};const file=d.querySelector("#avatarFile").files[0];if(file){if(file.size>12*1024*1024)throw new Error("Profil fotoğrafı en fazla 12 MB olabilir");const optimizedAvatar=await tikoraRenderAvatar(file);const ext=(optimizedAvatar.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"")||"jpg";const path=`avatars/${user.id}/${Date.now()}.${ext}`;const up=await client.storage.from("media").upload(path,optimizedAvatar,{upsert:true,contentType:optimizedAvatar.type||"image/jpeg"});if(up.error)throw up.error;patch.avatar_url=client.storage.from("media").getPublicUrl(path).data.publicUrl}const r=await client.from("profiles").update(patch).eq("id",user.id).select("id,username,is_private,avatar_url,display_name,bio,is_verified").single();if(r.error)throw r.error;profile=r.data;loadState.profileCacheUserId=null;loadState.profileLoadedAt=0;const box=$("myProfile");if(box)delete box.dataset.loaded;d.close();d.remove();toast("Profil kaydedildi");await loadProfile();}catch(error){safeErr(error);save.disabled=false;save.textContent="Kaydet"}};d.addEventListener("close",()=>d.remove())}
async function clearInboxConversationForMe(peer){
 if(!peer||!user)return;
 if(!confirm("Bu sohbet gelen kutundan ve yalnızca senin hesabından silinsin mi? Karşı tarafın mesajları silinmez."))return;
 const {error}=await client.rpc("tikora_clear_chat_for_me",{p_peer_id:peer});
 if(error){safeErr(error);return}
 toast("Sohbet gelen kutundan silindi");
 const box=$("inboxList");if(box)delete box.dataset.loaded;
 await loadInbox(true);
}
function bindInboxThreadActions(box){
 box.querySelectorAll(".dmThread[data-peer]").forEach(row=>{
  if(row.dataset.longPressBound==="1")return;
  row.dataset.longPressBound="1";
  let timer=null;
  const cancel=()=>{if(timer!==null){clearTimeout(timer);timer=null}};
  const runDelete=()=>{row.dataset.longPressTriggered="1";if(navigator.vibrate)navigator.vibrate(25);void clearInboxConversationForMe(row.dataset.peer)};
  row.addEventListener("pointerdown",event=>{if(event.pointerType==="mouse"&&event.button!==0)return;cancel();timer=setTimeout(()=>{timer=null;runDelete()},550)});
  ["pointerup","pointerleave","pointercancel"].forEach(type=>row.addEventListener(type,cancel,{passive:true}));
  row.addEventListener("contextmenu",event=>{event.preventDefault();if(row.dataset.longPressTriggered!=="1")runDelete()});
  row.addEventListener("click",event=>{if(row.dataset.longPressTriggered==="1"){delete row.dataset.longPressTriggered;event.preventDefault();event.stopImmediatePropagation();return}openChat(row.dataset.peer)});
 });
}
async function loadInbox(force=false){
 const box=$("inboxList");if(!box)return;
 if(!user?.id){box.innerHTML="<p class='empty'>Mesajları görmek için giriş yapmalısın.</p>";return}
 if(!force&&box.dataset.loaded==="1"&&Date.now()-loadState.inboxLoadedAt<60000)return;
 if(loadState.inboxPromise)return loadState.inboxPromise;
 if(box.dataset.loaded!=="1")box.innerHTML="<p class='empty'>Mesajlar yükleniyor…</p>";
 const requestUserId=user.id;
 loadState.inboxPromise=(async()=>{
  try{
   const [messagesResult,hiddenResult,clearResult,groupsResult]=await Promise.all([
    client.from("messages").select("id,sender_id,receiver_id,body,created_at").or("sender_id.eq."+requestUserId+",receiver_id.eq."+requestUserId).order("created_at",{ascending:false}).limit(150),
    client.from("message_hidden_for_user").select("message_id").eq("user_id",requestUserId),
    client.from("conversation_clears").select("peer_id,cleared_at").eq("user_id",requestUserId),
    client.from("tikora_chat_group_members").select("group_id,role,tikora_chat_groups(id,name,created_at)").eq("user_id",requestUserId)
   ]);
   if(messagesResult.error||hiddenResult.error||clearResult.error||groupsResult.error)throw(messagesResult.error||hiddenResult.error||clearResult.error||groupsResult.error);
   const rawRows=messagesResult.data||[];
   const hiddenIds=new Set((hiddenResult.data||[]).map(x=>x.message_id)),cleared=Object.fromEntries((clearResult.data||[]).map(x=>[x.peer_id,x.cleared_at]));
   const rows=rawRows.filter(m=>{const peer=m.sender_id===requestUserId?m.receiver_id:m.sender_id;return !hiddenIds.has(m.id)&&(!cleared[peer]||new Date(m.created_at)>new Date(cleared[peer]))});
   const ids=[...new Set(rows.map(m=>m.sender_id===requestUserId?m.receiver_id:m.sender_id))];
   let people=[];
   if(ids.length){const r=await client.from("profiles").select("id,username,avatar_url").in("id",ids);if(r.error)throw r.error;people=r.data||[]}
   const peopleById=Object.fromEntries(people.map(p=>[p.id,p])),latest={};
   rows.forEach(m=>{const id=m.sender_id===requestUserId?m.receiver_id:m.sender_id;if(!latest[id])latest[id]=m});
   const directHtml=Object.entries(latest).map(([id,m])=>{
    const p=peopleById[id]||{},name=p.username||"kullanici";
    const av=p.avatar_url?'<img class="dmAvatar" loading="lazy" decoding="async" src="'+esc(p.avatar_url)+'">':'<span class="dmAvatar dmInitial">'+esc(name[0]?.toUpperCase()||"?")+'</span>';
    return '<button type="button" class="dmThread" data-peer="'+id+'" data-search-text="'+esc(name.toLocaleLowerCase("tr"))+'">'+av+'<span class="dmThreadText"><b>@'+esc(name)+' '+founderBadge(id)+'</b><small>'+esc(m.body||"Medya")+'</small></span><time>'+new Date(m.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})+'</time></button>';
   }).join("");
   const groupRows=(groupsResult.data||[]).map(x=>x.tikora_chat_groups).filter(Boolean);
   const groupHtml=groupRows.map(g=>'<button type="button" class="dmThread dmGroupThread" data-group-id="'+g.id+'" data-search-text="'+esc((g.name||"Grup").toLocaleLowerCase("tr"))+'"><span class="dmAvatar dmGroupAvatar">👥</span><span class="dmThreadText"><b>'+esc(g.name||"Grup sohbeti")+'</b><small>Grup sohbeti · Mesajları aç</small></span><span class="dmGroupChevron">›</span></button>').join("");
   box.innerHTML=groupHtml+directHtml||"<div class='dmEmpty'><div>✉</div><b>Mesajların</b><p>Arkadaşlarına fotoğraf, video ve mesaj gönder.</p></div>";
   bindInboxThreadActions(box);
   box.querySelectorAll("[data-group-id]").forEach(row=>row.addEventListener("click",()=>openGroupChat(row.dataset.groupId,row.querySelector("b")?.textContent||"Grup sohbeti")));
   box.dataset.loaded="1";loadState.inboxLoadedAt=Date.now();filterInboxThreads();
  }catch(error){console.error("Mesaj kutusu yüklenemedi:",error);if(box.dataset.loaded!=="1")box.innerHTML='<p class="empty">Mesajlar yüklenemedi: '+esc(error?.message||"Bağlantını kontrol et.")+'</p><button type="button" id="retryInboxLoad">Tekrar dene</button>';}
 })().finally(()=>loadState.inboxPromise=null);
 return loadState.inboxPromise;
}

let activeGroupId=null;
async function openGroupChat(groupId,groupName){
 if(!user?.id||!groupId)return;
 activeGroupId=groupId;
 const list=$("inboxList"),search=$("dmSearch"),area=$("chatArea");
 if(list)list.hidden=true;if(search?.parentElement)search.parentElement.hidden=true;
 if(!area)return;
 area.innerHTML="<p class='empty'>Grup sohbeti yükleniyor…</p>";
 try{
  const [membership,messages]=await Promise.all([
   client.from("tikora_chat_group_members").select("group_id").eq("group_id",groupId).eq("user_id",user.id).maybeSingle(),
   client.from("tikora_chat_group_messages").select("id,sender_id,body,created_at").eq("group_id",groupId).order("created_at",{ascending:true}).limit(150)
  ]);
  if(membership.error||messages.error)throw(membership.error||messages.error);
  if(!membership.data){area.innerHTML="<p class='empty'>Bu grup sohbetine erişimin yok.</p>";return}
  const ids=[...new Set((messages.data||[]).map(m=>m.sender_id))];let people=[];
  if(ids.length){const p=await client.from("profiles").select("id,username").in("id",ids);if(p.error)throw p.error;people=p.data||[]}
  const names=Object.fromEntries(people.map(p=>[p.id,p.username||"kullanıcı"]));
  const rows=(messages.data||[]).map(m=>{
   const outgoing=m.sender_id===user.id;
   return '<div class="dmMessageRow '+(outgoing?"outgoing":"incoming")+'"><small>'+esc(names[m.sender_id]||"kullanıcı")+'</small><p class="bubble '+(outgoing?"mine":"theirs")+'">'+esc(m.body)+'</p><time>'+new Date(m.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})+'</time></div>';
  }).join("");
  area.innerHTML='<div class="chatHead dmChatHead"><button id="backGroupInbox" type="button" aria-label="Geri">‹</button><span class="dmAvatar dmGroupAvatar">👥</span><div><b>'+esc(groupName)+'</b><small>Grup sohbeti</small></div></div><div id="groupChatHistory" class="dmChatHistory">'+(rows||"<p class='empty'>Henüz mesaj yok. İlk mesajı sen gönder!</p>")+'</div><div class="chatComposer dmComposer"><textarea id="groupChatText" placeholder="Gruba mesaj yaz..." rows="1"></textarea><button id="sendGroupChat" type="button" aria-label="Gönder">➤</button></div>';
  const history=$("groupChatHistory");if(history)history.scrollTop=history.scrollHeight;
  $("backGroupInbox").onclick=()=>{activeGroupId=null;area.innerHTML="";if(list)list.hidden=false;if(search?.parentElement)search.parentElement.hidden=false;loadInbox(true)};
  $("sendGroupChat").onclick=sendGroupChatMessage;
  $("groupChatText").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendGroupChatMessage()}});
 }catch(error){console.error("Grup sohbeti yüklenemedi",error);area.innerHTML='<p class="empty">Grup sohbeti açılamadı: '+esc(error?.message||"Bağlantını kontrol et.")+'</p><button id="backGroupInbox" type="button">Geri</button>';$("backGroupInbox").onclick=()=>{activeGroupId=null;area.innerHTML="";if(list)list.hidden=false;if(search?.parentElement)search.parentElement.hidden=false}}
}
async function sendGroupChatMessage(){
 const input=$("groupChatText"),body=input?.value.trim();if(!body||!activeGroupId||!user?.id)return;
 const button=$("sendGroupChat");if(button)button.disabled=true;
 try{
  const {error}=await client.from("tikora_chat_group_messages").insert({group_id:activeGroupId,sender_id:user.id,body});
  if(error)throw error;
  input.value="";const history=$("groupChatHistory");if(history){const row=document.createElement("div");row.className="dmMessageRow outgoing";const bubble=document.createElement("p");bubble.className="bubble mine";bubble.textContent=body;row.appendChild(bubble);history.appendChild(row);history.scrollTop=history.scrollHeight}
 }catch(error){toast("Grup mesajı gönderilemedi: "+(error?.message||"Tekrar dene"))}
 finally{if(button)button.disabled=false}
}
function ensureDmInboxChrome(){
 const screen=$("messages");if(!screen)return;
 let header=screen.querySelector(".dmInboxHeader");
 if(!header){
  header=document.createElement("div");header.className="dmInboxHeader";
  const title=document.createElement("h2");title.textContent="Mesajlar";
  const requests=document.createElement("button");requests.id="dmRequests";requests.type="button";requests.className="dmRequestsLink";requests.textContent="İstekler";
  const badge=document.createElement("i");badge.id="dmRequestCount";badge.hidden=true;requests.appendChild(badge);
  const actions=document.createElement("div");actions.className="dmHeaderActions";
  const group=document.createElement("button");group.id="dmGroupCreate";group.type="button";group.setAttribute("aria-label","Grup sohbeti oluştur");group.title="Grup sohbeti oluştur";
  group.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"></circle><path d="M2.5 20v-1.5A5.5 5.5 0 0 1 8 13h2a5.5 5.5 0 0 1 5.5 5.5V20M17 8v6M14 11h6"></path></svg>';
  const searchButton=document.createElement("button");searchButton.id="dmSearchFocus";searchButton.type="button";searchButton.setAttribute("aria-label","Mesajlarda ara");searchButton.title="Mesajlarda ara";
  searchButton.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="7.3"></circle><path d="m16.2 16.2 4.3 4.3"></path></svg>';
  actions.append(group,searchButton);header.append(title,requests,actions);
  const inbox=screen.querySelector("#inboxList");screen.insertBefore(header,inbox||screen.firstChild);
 }
 const force=(el,styles)=>{if(!el)return;for(const [key,value] of Object.entries(styles))el.style.setProperty(key,value,"important")};
 force(header,{display:"flex",visibility:"visible",opacity:"1",width:"100%",boxSizing:"border-box",alignItems:"center",justifyContent:"space-between",gap:"8px",minHeight:"58px",padding:"14px 12px 10px",position:"relative",zIndex:"2",background:"#0b1422",color:"#f5f7fc"});
 const title=header.querySelector("h2");force(title,{display:"block",visibility:"visible",opacity:"1",color:"#f5f7fc",fontSize:"24px",margin:"0",whiteSpace:"nowrap"});
 const requests=header.querySelector("#dmRequests");force(requests,{display:"inline-flex",visibility:"visible",opacity:"1",flex:"0 0 auto",width:"auto",minWidth:"0",height:"36px",padding:"0 6px",margin:"0 auto 0 4px",border:"0",background:"transparent",color:"#b6a5ff",fontSize:"14px",whiteSpace:"nowrap"});
 const actions=header.querySelector(".dmHeaderActions");force(actions,{display:"flex",visibility:"visible",opacity:"1",flex:"0 0 auto",alignItems:"center",gap:"8px"});
 for(const id of ["dmGroupCreate","dmSearchFocus"]){const button=header.querySelector("#"+id);force(button,{display:"grid",visibility:"visible",opacity:"1",placeItems:"center",flex:"0 0 38px",width:"38px",height:"38px",minWidth:"38px",padding:"5px",border:"0",borderRadius:"50%",background:"transparent",color:"#f5f7fc",cursor:"pointer"});const svg=button?.querySelector("svg");force(svg,{display:"block",width:"25px",height:"25px",fill:"none",stroke:"currentColor",strokeWidth:"1.9",strokeLinecap:"round",strokeLinejoin:"round"})}
 let search=screen.querySelector(".dmSearchWrap");
 if(!search){search=document.createElement("div");search.className="dmSearchWrap";search.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="7.3"></circle><path d="m16.2 16.2 4.3 4.3"></path></svg><input id="dmSearch" type="search" placeholder="Mesajlarda ara" autocomplete="off">';screen.insertBefore(search,screen.querySelector("#inboxList")||null)}
 force(search,{display:"flex",visibility:"visible",opacity:"1",width:"auto",minHeight:"44px",height:"44px",alignItems:"center",gap:"10px",margin:"8px 14px 12px",padding:"0 13px",borderRadius:"13px",background:"#1a2639",color:"#aeb9ca",position:"relative",zIndex:"2"});
 const input=search.querySelector("#dmSearch");force(input,{display:"block",visibility:"visible",opacity:"1",flex:"1 1 auto",width:"100%",height:"100%",minWidth:"0",margin:"0",padding:"0",border:"0",outline:"0",background:"transparent",color:"#fff",fontSize:"15px"});
 if(requests)requests.onclick=showMessageRequests;
 const group=header.querySelector("#dmGroupCreate");if(group)group.onclick=createChatGroup;
 const searchButton=header.querySelector("#dmSearchFocus");if(searchButton)searchButton.onclick=()=>{input?.focus();input?.scrollIntoView({behavior:"smooth",block:"nearest"})};
 if(input)input.oninput=filterInboxThreads;
}
function filterInboxThreads(){
 const q=($("dmSearch")?.value||"").trim().toLocaleLowerCase("tr");
 document.querySelectorAll("#inboxList .dmThread").forEach(row=>{
  const text=(row.dataset.searchText||row.innerText||"").toLocaleLowerCase("tr");
  row.hidden=!!q&&!text.includes(q);
 });
}

async function showMessageRequests(){
 if(!user?.id)return;
 const button=$("dmRequests");if(button)button.disabled=true;
 try{
  const {data,error}=await client.from("notifications").select("id,type,actor_id,reference_id,is_read,created_at").eq("user_id",user.id).eq("type","message_request").order("created_at",{ascending:false}).limit(100);
  if(error)throw error;
  const rows=data||[],ids=[...new Set(rows.map(row=>row.actor_id).filter(Boolean))];
  let people=[];
  if(ids.length){const result=await client.from("profiles").select("id,username,avatar_url,is_verified").in("id",ids);if(result.error)throw result.error;people=result.data||[]}
  const byId=new Map(people.map(person=>[person.id,person]));
  const dialog=document.createElement("dialog");dialog.className="dmGroupDialog dmRequestsDialog";
  dialog.innerHTML='<div class="dmRequestsHead"><h2>Mesaj istekleri</h2><button type="button" id="closeMessageRequests" aria-label="Kapat">×</button></div><div id="messageRequestRows" class="dmRequestRows"></div>';
  const list=dialog.querySelector("#messageRequestRows");
  if(!rows.length){const empty=document.createElement("p");empty.className="dmRequestsEmpty";empty.textContent="Bekleyen mesaj isteği yok.";list.appendChild(empty)}
  rows.forEach(row=>{
   const person=byId.get(row.actor_id),item=document.createElement("button");item.type="button";item.className="dmRequestItem";
   const avatar=document.createElement("span");avatar.className="dmRequestAvatar";avatar.textContent=(person?.username||"T")[0].toLocaleUpperCase("tr");
   const details=document.createElement("span");details.className="dmRequestDetails";
   const name=document.createElement("b");name.textContent="@"+(person?.username||"kullanıcı");
   const meta=document.createElement("small");meta.textContent=new Date(row.created_at).toLocaleString("tr-TR")+(row.is_read?"":" · Yeni");
   details.append(name,meta);item.append(avatar,details);item.onclick=async()=>{
    item.disabled=true;
    const update=await client.from("notifications").update({is_read:true}).eq("id",row.id).eq("user_id",user.id);
    if(update.error){item.disabled=false;safeErr(update.error);return}
    dialog.close();refreshMessageRequestCount();if(row.actor_id)openChat(row.actor_id);else toast("İstek gönderen kullanıcı bilgisi bulunamadı");
   };
   list.appendChild(item);
  });
  document.body.appendChild(dialog);dialog.showModal();
  dialog.querySelector("#closeMessageRequests").onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>{dialog.remove();refreshMessageRequestCount()});
 }catch(error){safeErr(error)}
 finally{if(button)button.disabled=false}
}
async function refreshMessageRequestCount(){
 if(!user?.id)return;
 const notice=await client.from("notifications").select("id",{count:"exact",head:true}).eq("user_id",user.id).eq("is_read",false).eq("type","message_request");
 if(notice.error){console.warn("Mesaj isteği sayısı alınamadı:",notice.error.message);return}
 const count=notice.count||0,badge=$("dmRequestCount");
 if(badge){badge.hidden=!count;badge.textContent=count?String(count):""}
}
async function createChatGroup(){
 if(!user?.id)return;
 const d=document.createElement("dialog");d.className="dmGroupDialog";
 d.innerHTML='<h2>Yeni grup sohbeti</h2><label class="dmGroupNameLabel">Grup adı<input id="dmGroupName" maxlength="60" placeholder="Grup adı"></label><input id="dmGroupMemberSearch" type="search" placeholder="Kişi ara"><div id="dmGroupCandidates" class="dmGroupCandidates">Kişiler yükleniyor…</div><p id="dmGroupStatus" class="dmGroupStatus"></p><div class="dmGroupDialogActions"><button type="button" id="dmGroupCancel" class="secondary">Vazgeç</button><button type="button" id="dmGroupSave">Grup oluştur</button></div>';
 document.body.appendChild(d);d.showModal();
 const candidates=d.querySelector("#dmGroupCandidates"),selected=new Set();
 d.querySelector("#dmGroupCancel").onclick=()=>d.close();d.addEventListener("close",()=>d.remove());
 const [following,followers]=await Promise.all([
  client.from("follows").select("following_id").eq("follower_id",user.id).limit(150),
  client.from("follows").select("follower_id").eq("following_id",user.id).limit(150)
 ]);
 if(following.error||followers.error){d.querySelector("#dmGroupStatus").textContent="Kişiler yüklenemedi.";return}
 const ids=[...new Set([...(following.data||[]).map(x=>x.following_id),...(followers.data||[]).map(x=>x.follower_id)])].filter(id=>id!==user.id);
 let people=[];if(ids.length){const r=await client.from("profiles").select("id,username").in("id",ids);if(r.error){d.querySelector("#dmGroupStatus").textContent="Kişiler yüklenemedi: "+r.error.message;return}people=r.data||[]}
 const draw=()=>{const q=(d.querySelector("#dmGroupMemberSearch").value||"").toLocaleLowerCase("tr");const rows=people.filter(p=>(p.username||"").toLocaleLowerCase("tr").includes(q));candidates.innerHTML=rows.map(p=>'<label class="dmGroupCandidate"><input type="checkbox" data-member="'+p.id+'" '+(selected.has(p.id)?"checked":"")+'><span>@'+esc(p.username||"kullanıcı")+'</span></label>').join("")||"<p>Uygun kişi bulunamadı.</p>";candidates.querySelectorAll("[data-member]").forEach(c=>c.onchange=()=>c.checked?selected.add(c.dataset.member):selected.delete(c.dataset.member))};
 d.querySelector("#dmGroupMemberSearch").oninput=draw;draw();
 d.querySelector("#dmGroupSave").onclick=async()=>{
  const name=d.querySelector("#dmGroupName").value.trim();if(selected.size<2){d.querySelector("#dmGroupStatus").textContent="Grup oluşturmak için en az iki kişi seç.";return}
  const save=d.querySelector("#dmGroupSave");save.disabled=true;
  try{const {data,error}=await client.rpc("tikora_create_chat_group",{p_name:name||"Yeni grup",p_member_ids:[...selected]});if(error)throw error;toast("Grup sohbeti oluşturuldu.");d.close();const list=$("inboxList");if(list)delete list.dataset.loaded;await loadInbox(true)}
  catch(error){d.querySelector("#dmGroupStatus").textContent="Grup oluşturulamadı: "+(error?.message||"Tekrar dene");save.disabled=false}
 };
}
async function openChat(id){
 if(!user||!id||id===user.id)return;
 activePeer=id;showScreen("messages",{skipInbox:true});
 const box=$("chatArea");if(!box)return;
 const requestUserId=user.id;
 box.innerHTML="<p class='empty'>Sohbet yükleniyor…</p>";
 try{
  // Fetch peer, message history and visibility metadata concurrently.
  const [profileResult,messagesResult,hiddenResult,clearResult]=await Promise.all([
   client.from("profiles").select("username,avatar_url,is_verified").eq("id",id).maybeSingle(),
   client.from("messages").select("id,sender_id,receiver_id,body,created_at").or(`and(sender_id.eq.${requestUserId},receiver_id.eq.${id}),and(sender_id.eq.${id},receiver_id.eq.${requestUserId})`).order("created_at",{ascending:true}).limit(100),
   client.from("message_hidden_for_user").select("message_id").eq("user_id",requestUserId),
   client.from("conversation_clears").select("cleared_at").eq("user_id",requestUserId).eq("peer_id",id).maybeSingle()
  ]);
  if(activePeer!==id||user?.id!==requestUserId)return;
  if(profileResult.error){box.innerHTML=`<p class='empty'>Kullanıcı bilgisi alınamadı: ${esc(profileResult.error.message)}</p>`;return}
  if(messagesResult.error){box.innerHTML=`<p class='empty'>Sohbet açılamadı: ${esc(messagesResult.error.message)}</p>`;return}
  if(hiddenResult.error||clearResult.error){box.innerHTML="<p class='empty'>Sohbet bilgileri alınamadı.</p>";return}
  const p=profileResult.data,rawMessages=messagesResult.data,hiddenIds=new Set((hiddenResult.data||[]).map(x=>x.message_id)),clearedAt=clearResult.data?.cleared_at;
  const data=(rawMessages||[]).filter(m=>!hiddenIds.has(m.id)&&(!clearedAt||new Date(m.created_at)>new Date(clearedAt)));
  const av=p?.avatar_url?`<img class="dmAvatar" loading="lazy" decoding="async" src="${esc(p.avatar_url)}">`:`<span class="dmAvatar dmInitial">${esc((p?.username||"?")[0].toUpperCase())}</span>`;
  const history=data.map(renderChatMessage).join("");
  box.innerHTML=`<div class="chatHead dmChatHead"><button id="backInbox" type="button">‹</button>${av}<div><b>@${esc(p?.username||"kullanici")} ${verifiedBadge(p?.is_verified)}${founderBadge(id)}</b><small>TIKORA mesajları</small><button id="clearChatForMe" type="button" class="dmClearChat">Sohbeti temizle</button></div></div><div id="chatHistory" class="dmChatHistory">${history||"<p class='empty'>Henüz mesaj yok. Merhaba de!</p>"}</div><div class="chatComposer dmComposer"><button id="attachChat" type="button" aria-label="Fotoğraf veya video ekle">＋</button><input id="chatFile" type="file" accept="image/*,video/*" hidden><button id="recordVoice" type="button" aria-label="Sesli mesaj kaydet">🎙</button><textarea id="chatText" placeholder="Mesaj..." rows="1"></textarea><button id="sendChat" type="button" aria-label="Gönder">➤</button></div>`;
  $("backInbox").onclick=()=>{activePeer=null;box.innerHTML="";loadInbox(true)};
  $("clearChatForMe").onclick=clearChatForMe;$("sendChat").onclick=sendChat;
  $("chatText").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendChat()}});
  $("attachChat").onclick=()=>$("chatFile").click();$("chatFile").onchange=sendChatMedia;$("recordVoice").onclick=recordVoiceMessage;
  startChatRealtime(id);const hist=$("chatHistory");if(hist)hist.scrollTop=hist.scrollHeight;
 }catch(error){console.error("Sohbet yüklenemedi:",error);if(activePeer===id)box.innerHTML=`<p class='empty'>Sohbet yüklenemedi: ${esc(error?.message||"Bağlantını kontrol et.")}</p>`;}
}

function renderChatMessage(m){const out=m.sender_id===user.id,unsent=m.body==='Bu mesaj gönderimden geri alındı.';let html='<div class="dmMessageRow '+(out?'outgoing':'incoming')+'" data-message-id="'+m.id+'"><p class="bubble '+(out?'mine':'theirs')+'">'+(unsent?esc(m.body):chatBodyHtml(m.body))+'</p><time>'+new Date(m.created_at).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})+'</time><div class="dmMessageActions"><button type="button" data-message-action="hide" data-message-id="'+m.id+'">Kendim için sil</button>'+(out&&!unsent?'<button type="button" data-message-action="unsend" data-message-id="'+m.id+'">Herkesten geri al</button>':'')+'</div></div>';return html}
async function chatMessageAction(action,id){if(action==='unsend'&&!confirm('Mesaj iki taraftan geri alınacak. Emin misin?'))return;const {error}=await client.rpc(action==='hide'?'tikora_delete_message_for_me':'tikora_unsend_message',{p_message_id:id});if(error){toast(error.message);return}if(activePeer)await openChat(activePeer);loadInbox(true)}
async function clearChatForMe(){if(!activePeer||!confirm('Sohbet yalnızca senin tarafından temizlenecek. Devam edilsin mi?'))return;const {error}=await client.rpc('tikora_clear_chat_for_me',{p_peer_id:activePeer});if(error){toast(error.message);return}await openChat(activePeer);loadInbox(true)}
async function uploadChatMedia(file,type){if(!file||!activePeer||!user)return;if(!(await canMessagePeer(activePeer)))return;if(file.size>50*1024*1024){toast("Dosya en fazla 50 MB olabilir");return}if(type==="image"&&file.type==="image/jpeg"){try{file=await tikoraRenderImage(file,{})}catch(error){safeErr(error);return}}const ext=(file.name?.split(".").pop()|| (type==="audio"?"webm":type)).toLowerCase();const path=`messages/${user.id}/${Date.now()}.${ext}`;const up=await client.storage.from("media").upload(path,file,{upsert:false});if(up.error){safeErr(up.error);return}const url=client.storage.from("media").getPublicUrl(path).data.publicUrl;const {error}=await client.from("messages").insert({sender_id:user.id,receiver_id:activePeer,body:`[TIKORA_MEDIA:${type}]${url}`});if(error){safeErr(error);return}await client.from("notifications").insert({user_id:activePeer,actor_id:user.id,type:"message",reference_id:user.id});await openChat(activePeer)}
async function sendChatMedia(){const input=$("chatFile"),file=input?.files?.[0];if(!file)return;await uploadChatMedia(file,file.type.startsWith("video")?"video":"image");input.value=""}
async function recordVoiceMessage(){if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast("Bu cihazda ses kaydı desteklenmiyor");return}const btn=$("recordVoice");try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const recorder=new MediaRecorder(stream);const chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());const blob=new Blob(chunks,{type:recorder.mimeType||"audio/webm"});await uploadChatMedia(new File([blob],`voice-${Date.now()}.webm`,{type:blob.type}),"audio");btn.textContent="🎙"};recorder.start();btn.textContent="■";btn.onclick=()=>recorder.stop();toast("Ses kaydediliyor. Bitirmek için ■ tuşuna bas.")}catch(e){toast("Mikrofon izni verilmedi veya kayıt başlatılamadı")}}
async function sendChat(){const input=$("chatText"),body=input?.value.trim(),peer=activePeer;if(!body||!peer||!user)return;if(!(await canMessagePeer(peer)))return;const history=$("chatHistory"),btn=$("sendChat");if(!history||btn?.dataset.sending==="1")return;if(btn)btn.dataset.sending="1";const row=document.createElement("div");row.className="dmMessageRow outgoing";row.innerHTML=`<p class="bubble mine">${esc(body)}</p><time>Gönderiliyor…</time>`;history.appendChild(row);history.scrollTop=history.scrollHeight;input.value="";try{const {error}=await client.from("messages").insert({sender_id:user.id,receiver_id:peer,body});if(error)throw error;const time=row.querySelector("time");if(time)time.textContent=new Date().toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"});client.from("notifications").insert({user_id:peer,actor_id:user.id,type:"message",reference_id:user.id}).then(x=>{if(x.error)console.warn("Mesaj bildirimi kaydedilemedi:",x.error.message)});refreshNotificationCount()}catch(e){row.remove();input.value=body;safeErr(e)}finally{if(btn)delete btn.dataset.sending}}
async function loadStories(force=false){
 if(!force&&$("storyList")?.dataset.loaded==="1"&&Date.now()-loadState.storiesLoadedAt<90000)return;
 if(loadState.storiesPromise)return loadState.storiesPromise;
 loadState.storiesPromise=(async()=>{
  const {data,error}=await client.from("stories").select("id,user_id,media_url,media_type,expires_at,created_at,text_overlay,text_position_x,text_position_y,music_url").gt("expires_at",new Date().toISOString()).order("created_at",{ascending:false}).limit(50);
  if(error){$("storyList").innerHTML="";console.warn("Hikâyeler yüklenemedi",error.message);return}
  const ids=[...new Set((data||[]).map(x=>x.user_id).filter(Boolean))];let people=[];
  if(ids.length){const p=await client.from("profiles").select("id,username,avatar_url").in("id",ids);if(p.error){safeErr(p.error);return}people=p.data||[]}
  const peopleById=Object.fromEntries(people.map(p=>[p.id,p]));
  const own=peopleById[user?.id];
  const ownStory=(data||[]).some(item=>item.user_id===user?.id);
  const ownTile=$("storyAdd");
  if(ownTile){
   const avatar=own?.avatar_url||profile?.avatar_url||"";
   const circle=ownTile.querySelector(".ownStoryAvatar");
   if(circle){circle.innerHTML=avatar?'<img src="'+esc(avatar)+'" alt="Profil fotoğrafın">':'<span class="ownStoryInitial">'+esc((own?.username||profile?.username||user?.email||"T").slice(0,1).toUpperCase())+'</span>';}
   ownTile.classList.toggle("hasOwnStory",ownStory);
   ownTile.setAttribute("aria-label",ownStory?"Hikâyeni görüntüle veya yeni hikâye ekle":"Hikâye ekle");
  }
  const latestByUser=new Map();
  (data||[]).forEach(item=>{if(item.user_id!==user?.id&&!latestByUser.has(item.user_id))latestByUser.set(item.user_id,item)});
  $("storyList").innerHTML=[...latestByUser.entries()].map(([uid,item])=>{
   const person=peopleById[uid]||{},name=person.username||"kullanıcı";
   const avatar=person.avatar_url?'<img src="'+esc(person.avatar_url)+'" alt="">':'<span class="storyAvatarFallback">'+esc(name.slice(0,1).toUpperCase())+'</span>';
   return '<button type="button" class="storyItem" data-story="'+esc(item.id)+'"><span class="storyAvatarRing">'+avatar+'</span><span class="storyItemName">'+esc(name)+'</span></button>';
  }).join("");
  document.querySelectorAll("#storyList [data-story]").forEach(b=>b.onclick=()=>viewStory(b.dataset.story));
  $("storyList").dataset.loaded="1";loadState.storiesLoadedAt=Date.now();
 })().finally(()=>loadState.storiesPromise=null);
 return loadState.storiesPromise;
}

function handleTikoraStoryLiveTap(event){
 const rawTarget=event.target;
 const target=rawTarget instanceof Element?rawTarget:rawTarget?.parentElement;
 const button=target?.closest?.("#storyLive,[data-camera-mode=\"live\"]");
 if(!button||button.dataset.liveTapBusy==="1")return;
 if(event.cancelable)event.preventDefault();
 event.stopPropagation();
 event.stopImmediatePropagation?.();
 button.dataset.liveTapBusy="1";
 button.disabled=true;
 const unlock=()=>{button.dataset.liveTapBusy="0";button.disabled=false};
 setTimeout(unlock,1800);
 if(tikoraLiveStarting){
  const status=document.getElementById("liveStatus");
  if(status)status.textContent="Canlı yayın isteği zaten hazırlanıyor. Biraz bekle.";
  return;
 }
 window.tikoraStoryLiveTransition=true;
 window.tikoraLiveNavigationPending=true;
 window.tikoraLiveTransitionGuardUntil=Date.now()+30000;
 clearTimeout(window.tikoraLiveNavigationTimer);
 const dialog=button.closest("dialog");
 try{
  if(dialog){
   dialog.__tikoraClosingFromPop=true;
   dialog.addEventListener("close",()=>dialog.remove(),{once:true});
   if(dialog.open)dialog.close();else dialog.remove();
  }
 }catch(error){console.warn("Canlı yayın penceresi kapatılamadı; başlatma sürdürülecek:",error)}
 // Do not put navigation/UI work in front of the network sequence. The
 // start routine owns navigation and must always get the first chance to run.
 console.info("TIKORA LIVE: story button accepted; waiting for explicit host start");
 void prepareTikoraLiveScreen();
 window.tikoraStoryLiveTransition=false;
 window.tikoraLiveNavigationPending=false;
 window.tikoraLiveTransitionGuardUntil=0;
}
// Live action is bound directly to the actual story button when its dialog is created.
// Live action is bound directly to the actual story button when its dialog is created.


async function addStory(){
 // Keep the story composer singleton: rapid taps must never stack duplicate dialogs,
 // which would duplicate the caption field and the right-side editing toolbar.
 const activeStoryComposer=document.querySelector("dialog.storyComposerDialog[open]");
 if(activeStoryComposer){activeStoryComposer.focus();return}
 document.querySelectorAll("dialog.storyComposerDialog:not([open])").forEach(stale=>stale.remove());
 // Warm up the live video SDK while the user is still choosing a story action.
 preloadTikoraJitsi().catch(error=>console.warn("Canlı yayın servisi arka planda hazırlanamadı:",error));
 const d=document.createElement("dialog");d.className="storyComposerDialog instagramStoryPicker";
 d.innerHTML='<div class="igStoryTop igStoryCameraTop"><button type="button" id="closeStoryComposer" aria-label="Kapat">×</button><b>Hikâye</b><button type="button" id="storySettings" aria-label="Ayarlar">⚙</button></div><div class="igStoryCameraTools"><button type="button" id="storyTemplates" aria-label="Şablonlar">Aa</button><button type="button" id="openStoryMusic" aria-label="Müzik">♫</button><button type="button" id="storyCollage" aria-label="Kolaj">▧</button><button type="button" id="storyLive" aria-label="Canlı yayın">LIVE</button></div><div class="igStoryCameraViewport" id="igStoryCameraViewport"><video id="storyCameraPreview" autoplay muted playsinline></video><div class="igStoryCameraFallback" id="storyCameraFallback"><span class="igCameraGlyph">◎</span><b>Hikâyeni oluştur</b><small>Fotoğraf çek veya galerinden seç</small><button type="button" id="openStoryCamera">Kamerayı aç</button></div></div><div class="igStoryCameraDock"><button type="button" id="openStoryGallery" class="igStoryGalleryThumb" aria-label="Galeriyi aç"><span>▧</span><small>Galeri</small></button><button type="button" id="storyShutter" class="igStoryShutter" aria-label="Fotoğraf çek"><span></span></button><button type="button" id="storyFlipCamera" class="igStoryFlip" aria-label="Kamerayı değiştir">↻</button></div><div class="igStoryModeRail" role="group" aria-label="Kamera modu"><button type="button" data-camera-mode="post">GÖNDERİ</button><button type="button" data-camera-mode="story" class="active" aria-pressed="true">HİKÂYE</button><button type="button" data-camera-mode="reels">REELS</button><button type="button" data-camera-mode="live">CANLI</button></div><div class="igGalleryHead"><b>Son fotoğraflar</b><button type="button" id="pickMoreMedia">Tümünü gör</button></div><div class="igGalleryNotice">Galerinden fotoğraf veya video seçebilirsin.</div><div class="igGalleryGrid" id="igGalleryGrid"></div><div class="igStoryExtras" id="igStoryExtras" hidden><section class="igExtraPanel"><h3>⚡ Hızlı Araçlar</h3><div class="igQuickTools"><button type="button" data-story-tool="text"><i>Aa</i><span>Metin</span></button><button type="button" data-story-tool="sticker"><i>☻</i><span>Çıkartma</span></button><button type="button" data-story-tool="question"><i>?</i><span>Soru</span></button><button type="button" data-story-tool="poll"><i>☷</i><span>Anket</span></button><button type="button" data-story-tool="location"><i>⌖</i><span>Konum</span></button></div></section><section class="igExtraPanel"><div class="igExtraTitle"><h3>Son Kullanılan Şablonlar</h3><button type="button" id="showAllStoryTemplates">Tümünü Gör ›</button></div><div class="igRecentTemplates"><button type="button" data-recent-template="sunset" aria-label="Gün batımı şablonu"><i class="igRecentSunset"></i></button><button type="button" data-recent-template="lavender" aria-label="Lila şablonu"><i class="igRecentHeart">♡</i></button><button type="button" data-recent-template="midnight" aria-label="Gece şablonu"><i class="igRecentFrame"></i></button><button type="button" data-recent-template="forest" aria-label="Doğa şablonu"><i class="igRecentGlow">♥</i></button></div></section><section class="igExtraPanel"><div class="igExtraTitle"><h3>Albümlerim</h3><button type="button" id="showStoryAlbums">Tümünü Gör ›</button></div><div class="igStoryAlbums"><button type="button" data-story-album="camera"><i>📷</i><b>Kamera</b><small>Fotoğraf çek</small></button><button type="button" data-story-album="screenshots"><i>▧</i><b>Ekran Görüntüsü</b><small>Galeriden seç</small></button><button type="button" data-story-album="downloads"><i>↓</i><b>İndirilenler</b><small>Galeriden seç</small></button><button type="button" data-story-album="whatsapp"><i>◉</i><b>WhatsApp</b><small>Galeriden seç</small></button></div></section><section class="igExtraStorage"><b>Telefon Depolaması</b><span>Depolama bilgisi cihaz ayarlarından görüntülenir</span></section></div><input id="storyMediaInput" type="file" accept="image/*,video/*" hidden><input id="storyCollageInput" type="file" accept="image/*" multiple hidden><input id="storyCameraInput" type="file" accept="image/*" capture="environment" hidden><div class="igStoryEditor" id="igStoryEditor" hidden><div class="igStoryEditorTop"><button type="button" id="backToGallery" aria-label="Geri">‹</button><b>Hikâye düzenle</b><button type="button" id="storyEditorDone" aria-label="Bitti">✓</button></div><div class="igStoryCanvasWrap"><div id="storyPreview" class="storyPreview"><span>Seçilen medya burada görünecek</span></div><div class="igStoryEditRail"><button type="button" id="storyTextTool" aria-label="Metin ekle">Aa</button><button type="button" id="storyStickerTool" aria-label="Çıkartma ekle">☻</button><button type="button" id="changeStoryMusic" aria-label="Müzik ekle">♫</button><button type="button" id="storyEffectsTool" aria-label="Efektler">✦</button><button type="button" id="storyMoreTools" aria-label="Diğer araçlar">⌄</button></div></div><div class="igStoryEditorBottom"><textarea id="storyTextInput" maxlength="220" placeholder="Bir açıklama ekle..."></textarea><div class="storyEditorTools"><label>Yazı rengi <input id="storyTextColor" type="color" value="#ffffff"></label><div id="storyMusicPreview" class="storyMusicPreview"></div></div><div class="igStoryShareRow"><button type="button" class="igStoryAudience" id="storyAudienceEveryone"><span class="igAudienceIcon">◉</span><span>Hikâyelerin</span></button><button type="button" class="igStoryAudience" id="storyAudienceClose"><span class="igAudienceIcon close">★</span><span>Yakın Arkadaşlar</span></button><button type="button" id="publishStory" class="storyPublishButton" aria-label="Hikâyeyi paylaş">➜</button></div></div></div><div class="igTemplateSheet" id="igTemplateSheet" hidden><div class="igTemplateHead"><b>Hikâye şablonu seç</b><button type="button" id="closeTemplateSheet">×</button></div><div class="igTemplateOptions"><button type="button" class="active" data-template-style="sunset"><span class="templateSwatch sunset"></span>Gün batımı</button><button type="button" data-template-style="ocean"><span class="templateSwatch ocean"></span>Okyanus</button><button type="button" data-template-style="lavender"><span class="templateSwatch lavender"></span>Lila</button><button type="button" data-template-style="midnight"><span class="templateSwatch midnight"></span>Gece</button><button type="button" data-template-style="cream"><span class="templateSwatch cream"></span>Sade</button><button type="button" data-template-style="forest"><span class="templateSwatch forest"></span>Doğa</button></div><textarea id="templateText" maxlength="220" placeholder="Şablonuna yazı ekle..."></textarea><button type="button" id="applyStoryTemplate" class="igMusicDone">Şablonu uygula</button></div><div class="igMusicSheet" id="igMusicSheet" hidden><div class="igMusicHandle"></div><div class="igMusicSearch"><span>⌕</span><input id="storyMusicSearch" type="search" placeholder="Ara..." maxlength="80"></div><div class="igMusicTabs"><button type="button" class="active" data-music-tab="turkish">Türkçe</button><button type="button" data-music-tab="trending">Gündemde</button><button type="button" data-music-tab="saved">Kaydedilenler</button><button type="button" data-music-tab="original">Orijinal sesler</button></div><div id="storyMusicResults" class="igMusicResults"><p class="igMusicHint">Şarkı veya sanatçı ara. Kullanılabilir lisanslı parçalar burada listelenir.</p></div><button type="button" id="closeMusicSheet" class="igMusicDone">Bitti</button></div><div class="igEmojiSheet" id="igEmojiSheet" hidden><div class="igEmojiHead"><b>Emoji seç</b><button type="button" id="closeEmojiSheet">Bitti</button></div><div class="igEmojiCategories"><button type="button" data-emoji-category="smileys">Yüzler</button><button type="button" data-emoji-category="hearts">Kalpler</button><button type="button" data-emoji-category="nature">Doğa</button><button type="button" data-emoji-category="objects">Nesneler</button><button type="button" data-emoji-category="symbols">Semboller</button></div><div class="igEmojiGrid" id="igEmojiGrid"></div></div><input id="storyMusicInput" type="file" accept="audio/*" hidden></div>';
 // Bind the Live action directly to this dialog's only Live button.
 const storyLiveButton=d.querySelector("#storyLive");
 if(!storyLiveButton)throw new Error("Hikâye Canlı Yayın düğmesi oluşturulamadı");
 storyLiveButton.type="button";
 storyLiveButton.setAttribute("aria-label","Canlı yayını başlat");
 storyLiveButton.style.touchAction="manipulation";
 // Android WebView can miss a synthesized click on buttons inside a native-backed dialog.
 // Start on the first completed touch/pointer gesture; the handler lock prevents duplicates.
 storyLiveButton.addEventListener("pointerup",handleTikoraStoryLiveTap,{capture:true});
 storyLiveButton.addEventListener("touchend",handleTikoraStoryLiveTap,{capture:true,passive:false});
 storyLiveButton.addEventListener("click",handleTikoraStoryLiveTap,{capture:true});
 document.body.appendChild(d);d.showModal();
 const mediaInput=d.querySelector("#storyMediaInput"),cameraInput=d.querySelector("#storyCameraInput"),musicInput=d.querySelector("#storyMusicInput"),textInput=d.querySelector("#storyTextInput"),colorInput=d.querySelector("#storyTextColor"),preview=d.querySelector("#storyPreview"),musicPreview=d.querySelector("#storyMusicPreview"),publish=d.querySelector("#publishStory"),musicSearch=d.querySelector("#storyMusicSearch"),musicResults=d.querySelector("#storyMusicResults"),musicSheet=d.querySelector("#igMusicSheet"),editor=d.querySelector("#igStoryEditor"),gallery=d.querySelector("#igGalleryGrid");
 let mediaPreviewUrl=null,musicPreviewUrl=null,selectedCatalogTrack=null,currentMusicTab="turkish",selectedTemplateStyle="sunset",storyTextX=50,storyTextY=50,storyEffectsOpen=false;let storyEditorHost=null,storyEditorState={};try{storyEditorHost=document.createElement("div");storyEditorHost.innerHTML=tikoraEditorMarkup("story");const storyPreviewTarget=editor.querySelector("#storyPreview");if(storyPreviewTarget){storyEditorHost.className="tikoraStoryEffectsHost";const storyDialog=editor.closest("dialog");if(storyDialog)storyDialog.appendChild(storyEditorHost);else editor.appendChild(storyEditorHost);storyEditorHost.hidden=true;storyEditorState=tikoraBindMediaEditor(storyEditorHost,"story",v=>{storyEditorState=v;const target=preview.querySelector("img,video");if(target)target.style.filter=tikoraImageFilterCss(v);storyEditorHost.querySelectorAll("[data-preview-filter]").forEach(thumb=>{thumb.style.backgroundImage=mediaPreviewUrl?`url("${mediaPreviewUrl}")`:"none";thumb.style.filter=tikoraImageFilterCss({preset:thumb.dataset.previewFilter,brightness:100,contrast:100,saturation:100,blur:0})})})}}catch(storyEditorError){console.warn("Hikâye düzenleyici başlatılamadı; galeri ve kamera işlevleri korunuyor:",storyEditorError)}
 let storyCameraStream=null,storyCameraFacing="environment";
  let catalogPreviewAudio=null,catalogPreviewRow=null;
 const savedTracks=()=>{try{return JSON.parse(sessionStorage.getItem("tikoraSavedStoryTracks")||"[]")}catch(_){return[]}};
 const showEditor=()=>{d.classList.add("isEditingStory");gallery.hidden=true;d.querySelector(".igGalleryHead").hidden=true;d.querySelector(".igGalleryNotice").hidden=true;const extras=d.querySelector("#igStoryExtras");if(extras){extras.hidden=true;extras.style.setProperty("display","none","important")}editor.hidden=false;editor.style.setProperty("display","flex","important");const rail=editor.querySelector(".igStoryEditRail");if(rail){rail.hidden=false;rail.style.setProperty("display","flex","important")}renderPreview()};
 const renderMusicPreview=()=>{musicPreview.innerHTML="";if(selectedCatalogTrack){const p=document.createElement("p");p.textContent="♪ "+selectedCatalogTrack.title+" — "+selectedCatalogTrack.artist;const audio=document.createElement("audio");audio.controls=true;audio.preload="none";audio.src=selectedCatalogTrack.url;musicPreview.append(p,audio)}else if(musicInput.files?.[0]){const p=document.createElement("p");p.textContent="♪ "+musicInput.files[0].name;musicPreview.append(p)}};
 const showMusicSheet=()=>{textInput.blur();hideEmojiSheet?.();storyEffectsOpen=false;if(storyEditorHost){storyEditorHost.hidden=true;storyEditorHost.querySelector(".tikoraMediaEditor")?.classList.remove("isStoryEffectsOpen")}musicSheet.hidden=false;musicSheet.classList.add("isOpen");musicSheet.style.display="block";if(currentMusicTab==="turkish"&&!musicResults.dataset.loaded)loadTurkishMusic()};
 const hideMusicSheet=()=>{musicSheet.hidden=true;musicSheet.classList.remove("isOpen");musicSheet.style.removeProperty("display")};
 const useSelectedFile=file=>{if(!file)return;if(!/^(image|video)\//.test(file.type)){toast("Fotoğraf veya video seç");return}if(mediaPreviewUrl)URL.revokeObjectURL(mediaPreviewUrl);mediaPreviewUrl=URL.createObjectURL(file);const dt=new DataTransfer();dt.items.add(file);mediaInput.files=dt.files;const tile=document.createElement("button");tile.type="button";tile.className="igSelectedMedia";tile.innerHTML='<span>✓</span>';const thumb=document.createElement(file.type.startsWith("video/")?"video":"img");thumb.src=mediaPreviewUrl;if(thumb.tagName==="VIDEO"){thumb.muted=true;thumb.playsInline=true}tile.prepend(thumb);gallery.querySelectorAll(".igSelectedMedia").forEach(x=>x.remove());gallery.appendChild(tile);tile.onclick=showEditor;showEditor()};
 const cameraPreview=d.querySelector("#storyCameraPreview"),cameraFallback=d.querySelector("#storyCameraFallback");
 const stopStoryCamera=()=>{if(storyCameraStream){storyCameraStream.getTracks().forEach(track=>track.stop());storyCameraStream=null}if(cameraPreview)cameraPreview.srcObject=null};
 const startStoryCamera=async()=>{if(!navigator.mediaDevices?.getUserMedia){cameraFallback.hidden=false;cameraPreview.hidden=true;return}try{stopStoryCamera();storyCameraStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:storyCameraFacing},width:{ideal:1080},height:{ideal:1920}}});cameraPreview.srcObject=storyCameraStream;cameraPreview.hidden=false;cameraFallback.hidden=true;await cameraPreview.play()}catch(cameraError){console.warn("Canlı kamera önizlemesi açılamadı; cihaz kamerası seçicisi kullanılacak:",cameraError);cameraPreview.hidden=true;cameraFallback.hidden=false}};
 d.querySelector("#storyShutter").onclick=()=>{if(storyCameraStream&&cameraPreview.videoWidth){const canvas=document.createElement("canvas");canvas.width=cameraPreview.videoWidth;canvas.height=cameraPreview.videoHeight;canvas.getContext("2d").drawImage(cameraPreview,0,0,canvas.width,canvas.height);canvas.toBlob(blob=>{if(blob)useSelectedFile(new File([blob],"tikora-hikaye.jpg",{type:"image/jpeg"}));else cameraInput.click()},"image/jpeg",.92)}else cameraInput.click()};
 d.querySelector("#storyFlipCamera").onclick=async()=>{storyCameraFacing=storyCameraFacing==="environment"?"user":"environment";await startStoryCamera()};
 d.querySelector("#openStoryCamera").onclick=()=>{if(storyCameraStream)d.querySelector("#storyShutter").click();else cameraInput.click()};
 d.querySelector("#openStoryGallery").onclick=()=>mediaInput.click();d.querySelector("#pickMoreMedia").onclick=()=>mediaInput.click();
 startStoryCamera();
 const cameraModeButtons=[...d.querySelectorAll("[data-camera-mode]")];
 const activateCameraMode=mode=>cameraModeButtons.forEach(button=>{const active=button.dataset.cameraMode===mode;button.classList.toggle("active",active);button.setAttribute("aria-pressed",String(active))});
 cameraModeButtons.forEach(button=>{
  button.type="button";
  button.style.touchAction="manipulation";
  button.style.pointerEvents="auto";
  button.style.position="relative";
  button.style.zIndex="5";
  const handleCameraModeTap=event=>{
   const now=Date.now(),last=Number(button.dataset.cameraModeHandledAt||0);
   // Android WebView may emit pointerup/touchend without a reliable synthesized click.
   // A short per-button guard prevents pointer/touch/click from running the action twice.
   if(last&&now-last<650)return;
   button.dataset.cameraModeHandledAt=String(now);
   if(event.cancelable)event.preventDefault();
   event.stopPropagation();
   const mode=button.dataset.cameraMode;
   if(mode==="story"){activateCameraMode("story");startStoryCamera();return}
   if(mode==="live"){handleTikoraStoryLiveTap(event);return}
   const postDialog=$("postDialog"),mediaField=$("media"),captionField=$("caption"),heading=postDialog?.querySelector("h2"),publishButton=$("publish");
   if(!postDialog||!mediaField||!captionField)return;
   d.close();
   const isReel=mode==="reels";postDialog.dataset.mode=isReel?"reels":"post";mediaField.accept=isReel?"video/*":"image/*,video/*";captionField.placeholder=isReel?"Reels açıklaması ekle...":"Aklından neler geçiyor?";
   if(heading)heading.textContent=isReel?"Yeni Reels":"Yeni gönderi";if(publishButton)publishButton.textContent=isReel?"Reels'i paylaş":"Paylaş";
   requestAnimationFrame(()=>{if(!postDialog.open)postDialog.showModal()});
   const restore=()=>{postDialog.dataset.mode="post";mediaField.accept="image/*,video/*";captionField.placeholder="Aklından neler geçiyor?";if(heading)heading.textContent="Yeni gönderi";if(publishButton)publishButton.textContent="Paylaş";postDialog.removeEventListener("close",restore)};
   postDialog.addEventListener("close",restore);
  };
  button.addEventListener("pointerup",handleCameraModeTap,{capture:true});
  button.addEventListener("touchend",handleCameraModeTap,{capture:true,passive:false});
  button.addEventListener("click",handleCameraModeTap);
 });
 mediaInput.onchange=()=>useSelectedFile(mediaInput.files?.[0]);cameraInput.onchange=()=>useSelectedFile(cameraInput.files?.[0]);
 d.querySelector("#backToGallery").onclick=()=>{d.classList.remove("isEditingStory");editor.hidden=true;editor.style.removeProperty("display");gallery.hidden=false;d.querySelector(".igGalleryHead").hidden=false;d.querySelector(".igGalleryNotice").hidden=false;d.querySelector("#igStoryExtras").hidden=false};
 d.querySelector("#openStoryMusic").onclick=showMusicSheet;d.querySelector("#changeStoryMusic").onclick=showMusicSheet;d.querySelector("#closeMusicSheet").onclick=hideMusicSheet;
 const templateSheet=d.querySelector("#igTemplateSheet"),templateText=d.querySelector("#templateText"),collageInput=d.querySelector("#storyCollageInput");
 // The Live action is delegated at document level so it remains active even
 // if an optional story-editor initializer fails before its local bindings.

 d.querySelector("#storyTemplates").onclick=()=>{templateSheet.hidden=false};
 d.querySelector("#showAllStoryTemplates").onclick=()=>{templateSheet.hidden=false};
 d.querySelectorAll("[data-recent-template]").forEach(card=>card.onclick=()=>{const style=card.dataset.recentTemplate,choice=templateSheet.querySelector(`[data-template-style="${style}"]`);if(choice)choice.click();templateSheet.hidden=false;templateText.focus()});
 d.querySelectorAll("[data-story-tool]").forEach(tool=>tool.onclick=()=>{const kind=tool.dataset.storyTool;showEditor();if(kind==="sticker")textInput.value=(textInput.value+" ✨").trim();if(kind==="question")textInput.value=textInput.value||"Bana bir soru sor…";if(kind==="poll")textInput.value=textInput.value||"Sence nasıl?\nEvet  •  Hayır";if(kind==="text")textInput.focus();else if(kind==="sticker"||kind==="question"||kind==="poll")textInput.focus();else if(kind==="location"){textInput.value=textInput.value||"📍 Konumum";if(navigator.geolocation){navigator.geolocation.getCurrentPosition(position=>{textInput.value="📍 https://maps.google.com/?q="+position.coords.latitude+","+position.coords.longitude},()=>toast("Konum izni verilmedi"));}else toast("Bu cihazda konum kullanılamıyor");textInput.focus()}});
 d.querySelectorAll("[data-story-album]").forEach(album=>album.onclick=()=>{if(album.dataset.storyAlbum==="camera")cameraInput.click();else{toast("Açılan Android galerisinden ilgili albümü seçebilirsin");mediaInput.click()}});
 d.querySelector("#showStoryAlbums").onclick=()=>{toast("Albümler Android galeri seçicisinde görüntülenir");mediaInput.click()};
 d.querySelector("#closeTemplateSheet").onclick=()=>{templateSheet.hidden=true};
 templateSheet.querySelectorAll("[data-template-style]").forEach(button=>button.onclick=()=>{selectedTemplateStyle=button.dataset.templateStyle;templateSheet.querySelectorAll("[data-template-style]").forEach(x=>x.classList.toggle("active",x===button))});
 d.querySelector("#applyStoryTemplate").onclick=async()=>{const value=templateText.value.trim();if(!value){toast("Şablona yazı ekle");templateText.focus();return}const button=d.querySelector("#applyStoryTemplate");button.disabled=true;button.textContent="Hazırlanıyor…";try{const file=await createTemplateStoryFile(selectedTemplateStyle,value);templateSheet.hidden=true;textInput.value="";useSelectedFile(file)}catch(error){console.error(error);toast("Şablon oluşturulamadı")}finally{button.disabled=false;button.textContent="Şablonu uygula"}};
 d.querySelector("#storyCollage").onclick=()=>collageInput.click();
 collageInput.onchange=async()=>{const files=[...(collageInput.files||[])].filter(file=>file.type.startsWith("image/"));if(files.length<2){toast("Kolaj için en az 2 fotoğraf seç");collageInput.value="";return}if(files.length>6)toast("İlk 6 fotoğraf kolaja eklenecek");try{const file=await createStoryCollageFile(files.slice(0,6));useSelectedFile(file)}catch(error){console.error(error);toast("Kolaj oluşturulamadı")}finally{collageInput.value=""}};
 d.querySelector("#storySettings").onclick=()=>toast("Hikâye gizlilik ayarları hesap ayarlarından yönetilir");
 const createCanvasImageFile=(canvas,name)=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(new File([blob],name,{type:"image/png"})):reject(new Error("Görsel oluşturulamadı")),"image/png"));
 const createTemplateStoryFile=async(style,text)=>{
  const palettes={sunset:["#ff9966","#8f2d56"],ocean:["#136a8a","#267871"],lavender:["#614385","#516395"],midnight:["#090979","#020024"],cream:["#f6d365","#fda085"],forest:["#134e5e","#71b280"]};
  const colors=palettes[style]||palettes.sunset,canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1920;const ctx=canvas.getContext("2d"),gradient=ctx.createLinearGradient(0,0,1080,1920);gradient.addColorStop(0,colors[0]);gradient.addColorStop(1,colors[1]);ctx.fillStyle=gradient;ctx.fillRect(0,0,1080,1920);
  ctx.globalAlpha=.12;ctx.fillStyle="#fff";ctx.beginPath();ctx.arc(900,330,260,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(120,1560,340,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
  ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#ffffff";ctx.shadowColor="#00000055";ctx.shadowBlur=18;ctx.font="700 78px Arial,sans-serif";
  const words=text.split(/\s+/),lines=[];let line="";for(const word of words){const test=line?line+" "+word:word;if(ctx.measureText(test).width>850&&line){lines.push(line);line=word}else line=test}if(line)lines.push(line);
  let fontSize=78;if(lines.length>7)fontSize=Math.max(48,Math.floor(78*7/lines.length));ctx.font="700 "+fontSize+"px Arial,sans-serif";const lineHeight=fontSize*1.35,startY=960-(lines.length-1)*lineHeight/2;lines.forEach((row,i)=>ctx.fillText(row,540,startY+i*lineHeight,900));
  ctx.shadowBlur=0;ctx.font="700 30px Arial,sans-serif";ctx.globalAlpha=.82;ctx.fillText("TIKORA",540,1780);ctx.globalAlpha=1;return createCanvasImageFile(canvas,"tikora-hikaye-sablonu.png");
 };
 const createStoryCollageFile=async(files)=>{
  const W=1080,H=1350,gap=12,rows=Math.ceil(files.length/2),cellH=(H-gap*(rows+1))/rows,canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;const ctx=canvas.getContext("2d");ctx.fillStyle="#080808";ctx.fillRect(0,0,W,H);
  const load=file=>new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);resolve(img)};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Fotoğraf açılamadı"))};img.src=url});
  const images=await Promise.all(files.map(load));
  images.forEach((img,index)=>{const lastOdd=files.length%2===1&&index===files.length-1,span=lastOdd?W-2*gap:(W-3*gap)/2,x=lastOdd?gap:gap+(index%2)*(span+gap),y=gap+Math.floor(index/2)*(cellH+gap),w=span,h=cellH;const scale=Math.max(w/img.width,h/img.height),sw=w/scale,sh=h/scale,sx=(img.width-sw)/2,sy=(img.height-sh)/2;ctx.drawImage(img,sx,sy,sw,sh,x,y,w,h)});
  return createCanvasImageFile(canvas,"tikora-kolaj.png");
 };
 let musicBrowseContinue=null,musicBrowseBusy=false;
  const loadMusicBrowse=async(append=false)=>{
   if(musicBrowseBusy)return;musicBrowseBusy=true;
   if(!append){musicBrowseContinue=null;musicResults.dataset.loaded="";musicResults.innerHTML='<p class="igMusicHint">Müzikler yükleniyor…</p>'}
   else{const more=musicResults.querySelector("#loadMoreStoryMusic");if(more)more.textContent="Yükleniyor…"}
   try{
    const params=new URLSearchParams({action:"query",generator:"categorymembers",gcmtitle:"Category:Audio files of music",gcmtype:"file",gcmlimit:"50",prop:"imageinfo",iiprop:"url|mime|mediatype|extmetadata",iiextmetadatalanguage:"en",iiextmetadatafilter:"LicenseShortName|Artist|LicenseUrl",format:"json",origin:"*"});
    if(musicBrowseContinue)params.set("gcmcontinue",musicBrowseContinue);
    const response=await fetch("https://commons.wikimedia.org/w/api.php?"+params.toString());if(!response.ok)throw new Error("Müzik kataloğuna ulaşılamadı");
    const json=await response.json(),pages=Object.values(json.query?.pages||{});
    const tracks=pages.map(p=>{const info=p.imageinfo?.[0],meta=info?.extmetadata||{};return {title:(p.title||"").replace(/^File:/,""),url:info?.url,source:info?.descriptionurl,artist:(meta.Artist?.value||"Bilinmeyen sanatçı").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim(),license:(meta.LicenseShortName?.value||"").replace(/<[^>]*>/g," ").trim(),mime:info?.mime||"",mediaType:info?.mediatype||""}}).filter(t=>t.url&&t.mediaType==="AUDIO"&&/^audio\/(mpeg|ogg|wav|flac|mp4|aac)/i.test(t.mime)&&/(CC0|CC BY|Public domain)/i.test(t.license)&&!/(NC|ND)/i.test(t.license));
    musicBrowseContinue=json.continue?.gcmcontinue||null;musicResults.dataset.loaded="1";
    if(!append)musicResults.innerHTML="";
    const seen=new Set([...musicResults.querySelectorAll(".igMusicRow")].map(x=>x.dataset.trackUrl));
    tracks.forEach(track=>{if(seen.has(track.url))return;seen.add(track.url);const item=document.createElement("div");item.className="igMusicRow";item.dataset.trackUrl=track.url;const cover=document.createElement("div");cover.className="igMusicCover";cover.textContent="♫";const info=document.createElement("div");info.className="igMusicInfo";const title=document.createElement("b");title.textContent=track.title;const detail=document.createElement("small");detail.textContent=track.artist+" · "+track.license;info.append(title,detail);const actions=document.createElement("div");actions.className="igMusicActions";const save=document.createElement("button");save.type="button";save.textContent=savedTracks().some(x=>x.url===track.url)?"▣":"♧";save.title="Kaydet";save.onclick=()=>{const list=savedTracks(),exists=list.some(x=>x.url===track.url),next=exists?list.filter(x=>x.url!==track.url):[track,...list];sessionStorage.setItem("tikoraSavedStoryTracks",JSON.stringify(next));save.textContent=exists?"♧":"▣"};const choose=document.createElement("button");choose.type="button";choose.textContent="Seç";choose.onclick=()=>{selectedCatalogTrack=track;musicInput.value="";if(musicPreviewUrl){URL.revokeObjectURL(musicPreviewUrl);musicPreviewUrl=null}renderMusicPreview();hideMusicSheet();showEditor()};actions.append(save,choose);item.append(cover,info,actions);musicResults.appendChild(item)});
    if(!musicResults.querySelector(".igMusicRow"))musicResults.innerHTML='<p class="igMusicHint">Bu kategoride uygun lisanslı parça bulunamadı. Arama yapabilirsin.</p>';
    const previous=musicResults.querySelector("#loadMoreStoryMusic");if(previous)previous.remove();
    if(musicBrowseContinue){const more=document.createElement("button");more.id="loadMoreStoryMusic";more.type="button";more.className="igMusicDone";more.textContent="Daha fazla müzik yükle";more.onclick=()=>loadMusicBrowse(true);musicResults.appendChild(more)}
   }catch(error){if(!append)musicResults.innerHTML="";const hint=document.createElement("p");hint.className="igMusicHint";hint.textContent=error.message||"Müzikler yüklenemedi";musicResults.appendChild(hint)}
   finally{musicBrowseBusy=false}
  };
  const loadTurkishMusic=async()=>{
  musicResults.innerHTML='<p class="igMusicHint">Türkiye müzik listesi yükleniyor…</p>';
  try{
   const response=await fetch("https://rss.applemarketingtools.com/api/v2/tr/music/most-played/50/songs.json");if(!response.ok)throw new Error("Türkiye müzik listesi şu anda açılamıyor");
   const feed=await response.json(),items=feed.feed?.results||[],ids=items.map(x=>x.id).filter(Boolean);
   if(!ids.length)throw new Error("Türkiye listesinde parça bulunamadı");
   const lookup=await fetch("https://itunes.apple.com/lookup?country=tr&entity=song&id="+ids.join(","));if(!lookup.ok)throw new Error("Şarkı önizlemeleri alınamadı");
   const json=await lookup.json(),tracks=(json.results||[]).filter(x=>x.wrapperType==="track"&&x.previewUrl).map(x=>({title:x.trackName,artist:x.artistName,url:x.previewUrl,source:x.trackViewUrl,artwork:x.artworkUrl100,album:x.collectionName,license:"Apple Music önizlemesi · yaklaşık 30 sn",provider:"itunes"}));
   renderTracks(tracks);if(!tracks.length)musicResults.innerHTML='<p class="igMusicHint">Bu listedeki parçalar için dinleme önizlemesi bulunamadı. Sanatçı veya şarkı adıyla arayabilirsin.</p>';
  }catch(error){musicResults.innerHTML="";const note=document.createElement("p");note.className="igMusicHint";note.textContent=(error.message||"Türkiye listesi yüklenemedi")+" · Sanatçı veya şarkı adıyla arama yapabilirsin.";musicResults.appendChild(note)}
 };
 const searchCatalog=async()=>{
  const q=musicSearch.value.trim();if(q.length<2){musicResults.innerHTML='<p class="igMusicHint">Sanatçı veya şarkı adı için en az 2 harf yaz.</p>';return}
  musicResults.innerHTML='<p class="igMusicHint">“'+q.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))+'” aranıyor…</p>';
  try{
   const params=new URLSearchParams({term:q,country:"tr",media:"music",entity:"song",limit:"50"}),response=await fetch("https://itunes.apple.com/search?"+params.toString());if(!response.ok)throw new Error("Müzik araması şu anda kullanılamıyor");
   const json=await response.json(),tracks=(json.results||[]).filter(x=>x.previewUrl&&x.trackName&&x.artistName).map(x=>({title:x.trackName,artist:x.artistName,url:x.previewUrl,source:x.trackViewUrl,artwork:x.artworkUrl100,album:x.collectionName,license:"Apple Music önizlemesi · yaklaşık 30 sn",provider:"itunes"}));
   renderTracks(tracks);
   if(!tracks.length){const note=document.createElement("p");note.className="igMusicHint";note.textContent="Bu aramada önizlemesi bulunan parça çıkmadı. Şarkı adını veya sanatçı adını farklı yazarak dene.";musicResults.appendChild(note)}
  }catch(error){musicResults.innerHTML="";const note=document.createElement("p");note.className="igMusicHint";note.textContent=error.message||"Müzik aranırken hata oluştu";musicResults.appendChild(note)}
 };
 const stopCatalogPreview=()=>{if(catalogPreviewAudio){catalogPreviewAudio.pause();catalogPreviewAudio.currentTime=0;catalogPreviewAudio=null}if(catalogPreviewRow){catalogPreviewRow.classList.remove("isPreviewing");const indicator=catalogPreviewRow.querySelector(".igMusicPreviewState");if(indicator)indicator.textContent="▶ Dinle"}catalogPreviewRow=null};
 const toggleCatalogPreview=(track,row)=>{
  if(catalogPreviewRow===row){stopCatalogPreview();return}
  stopCatalogPreview();
  if(!track.url){toast("Bu parça için dinleme önizlemesi yok");return}
  const audio=new Audio(track.url);audio.preload="none";catalogPreviewAudio=audio;catalogPreviewRow=row;row.classList.add("isPreviewing");
  const indicator=row.querySelector(".igMusicPreviewState");if(indicator)indicator.textContent="Ⅱ Durdur";
  audio.addEventListener("ended",stopCatalogPreview,{once:true});
  audio.addEventListener("error",()=>{stopCatalogPreview();toast("Şarkı önizlemesi oynatılamadı")},{once:true});
  audio.play().catch(()=>{stopCatalogPreview();toast("Şarkı şu anda oynatılamıyor")});
 };
 const renderTracks=tracks=>{
  stopCatalogPreview();musicResults.innerHTML="";if(!tracks.length){musicResults.innerHTML='<p class="igMusicHint">Aramana uygun parça bulunamadı. Başka bir sanatçı veya şarkı dene.</p>';return}
  tracks.slice(0,50).forEach(track=>{
   const item=document.createElement("div");item.className="igMusicRow";item.dataset.trackUrl=track.url;item.setAttribute("role","button");item.setAttribute("tabindex","0");item.setAttribute("aria-label",track.title+" şarkısını dinle veya durdur");
   const cover=document.createElement("div");cover.className="igMusicCover";
   if(track.artwork){const art=document.createElement("img");art.src=track.artwork;art.alt="";cover.appendChild(art)}else cover.textContent="♫";
   const info=document.createElement("div");info.className="igMusicInfo";const title=document.createElement("b");title.textContent=track.title;
   const detail=document.createElement("small");detail.textContent=track.artist+(track.album?" · "+track.album:"")+" · "+(track.license||"Açık lisanslı ses");const state=document.createElement("small");state.className="igMusicPreviewState";state.textContent="▶ Dinle";info.append(title,detail,state);
   const actions=document.createElement("div");actions.className="igMusicActions";const save=document.createElement("button");save.type="button";save.textContent=savedTracks().some(x=>x.url===track.url)?"▣":"♧";save.title="Kaydet";
   save.onclick=event=>{event.stopPropagation();const list=savedTracks(),exists=list.some(x=>x.url===track.url),next=exists?list.filter(x=>x.url!==track.url):[track,...list];sessionStorage.setItem("tikoraSavedStoryTracks",JSON.stringify(next));save.textContent=exists?"♧":"▣"};
   const choose=document.createElement("button");choose.type="button";choose.textContent="Seç";choose.onclick=event=>{event.stopPropagation();stopCatalogPreview();selectedCatalogTrack=track;musicInput.value="";if(musicPreviewUrl){URL.revokeObjectURL(musicPreviewUrl);musicPreviewUrl=null}renderMusicPreview();hideMusicSheet();showEditor()};
   actions.append(save,choose);item.append(cover,info,actions);item.onclick=()=>toggleCatalogPreview(track,item);item.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();toggleCatalogPreview(track,item)}};musicResults.appendChild(item);
  });
 };
 d.querySelectorAll("[data-music-tab]").forEach(tab=>tab.onclick=()=>{d.querySelectorAll("[data-music-tab]").forEach(x=>x.classList.toggle("active",x===tab));currentMusicTab=tab.dataset.musicTab;if(currentMusicTab==="saved"){renderTracks(savedTracks())}else if(currentMusicTab==="turkish"){musicSearch.value="";loadTurkishMusic()}else if(currentMusicTab==="trending"){musicSearch.value="";loadMusicBrowse()}else if(currentMusicTab==="original"){musicResults.innerHTML='<p class="igMusicHint">Orijinal ses eklemek için hikâyene video yükleyebilir veya cihazından ses dosyası seçebilirsin.</p><button type="button" id="chooseLocalAudio" class="igMusicDone">Cihazımdan ses seç</button>';d.querySelector("#chooseLocalAudio").onclick=()=>musicInput.click()}else{loadMusicBrowse()}});
 let musicSearchTimer=null;
 musicSearch.addEventListener("input",()=>{clearTimeout(musicSearchTimer);const q=musicSearch.value.trim();if(q.length<2){if(!q)loadTurkishMusic();else musicResults.innerHTML='<p class="igMusicHint">En az 2 harf yaz.</p>';return}musicSearchTimer=setTimeout(searchCatalog,450)});
 musicSearch.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();clearTimeout(musicSearchTimer);searchCatalog()}});
 const renderPreview=()=>{preview.innerHTML="";preview.classList.remove("storyPreviewTextOnly");const file=mediaInput.files?.[0];if(file){const el=document.createElement(file.type.startsWith("video/")?"video":"img");el.src=mediaPreviewUrl||URL.createObjectURL(file);if(el.tagName==="VIDEO"){el.controls=true;el.playsInline=true;el.preload="metadata"}preview.appendChild(el)}else preview.classList.add("storyPreviewTextOnly");const value=textInput.value.trim();if(value){const overlay=document.createElement("div");overlay.className="storyPreviewOverlay";overlay.textContent=value;overlay.style.color=colorInput.value;overlay.style.left=storyTextX+"%";overlay.style.top=storyTextY+"%";overlay.style.transform="translate(-50%,-50%)";overlay.style.touchAction="none";preview.appendChild(overlay);let dragging=false;overlay.addEventListener("pointerdown",event=>{dragging=true;overlay.setPointerCapture(event.pointerId);event.preventDefault()});overlay.addEventListener("pointermove",event=>{if(!dragging)return;const rect=preview.getBoundingClientRect();storyTextX=Math.max(5,Math.min(95,((event.clientX-rect.left)/rect.width)*100));storyTextY=Math.max(5,Math.min(95,((event.clientY-rect.top)/rect.height)*100));overlay.style.left=storyTextX+"%";overlay.style.top=storyTextY+"%"});const stopDrag=()=>{dragging=false};overlay.addEventListener("pointerup",stopDrag);overlay.addEventListener("pointercancel",stopDrag)}if(!file&&!value){const empty=document.createElement("span");empty.textContent="Bir fotoğraf veya video seç";preview.appendChild(empty)}const mediaPreview=preview.querySelector("img,video");if(mediaPreview)mediaPreview.style.filter=tikoraImageFilterCss(storyEditorState||{})};
 d.querySelector("#storyTextTool").onclick=()=>{textInput.focus();textInput.scrollIntoView({block:"nearest",behavior:"smooth"})};
 const emojiSheet=d.querySelector("#igEmojiSheet"),emojiGrid=d.querySelector("#igEmojiGrid");
 const emojiGroups={smileys:["😀","😃","😄","😁","😆","😅","😂","🤣","😊","😇","🙂","😉","😍","🥰","😘","😎","🤩","🥳","😭","😡","🤔","🙌","👏","👍","👎","🙏"],hearts:["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💖","💗","💓","💕","💞","💘","💝","💟","❣️"],nature:["🌸","🌹","🌻","🌼","🌷","🌈","☀️","🌙","⭐","🌟","⚡","🔥","❄️","🌊","🍀","🌴","🌺","🦋"],objects:["🎸","🎧","🎵","🎤","📸","🎬","🎁","🏆","👑","💎","⚽","🏀","🎮","🚀","💡","🎉"],symbols:["✨","✦","★","☆","✔️","❌","💯","♾️","➕","➤","☮️","☯️","⚠️","❤️‍🔥"]};
 const renderEmojiGroup=(group="smileys")=>{emojiGrid.innerHTML="";(emojiGroups[group]||emojiGroups.smileys).forEach(emoji=>{const b=document.createElement("button");b.type="button";b.className="igEmojiChoice";b.textContent=emoji;b.onclick=()=>{textInput.value=(textInput.value+" "+emoji).trim();renderPreview();hideEmojiSheet()};emojiGrid.appendChild(b)})};
 const showEmojiSheet=()=>{textInput.blur();hideMusicSheet();if(storyEditorHost){storyEditorHost.hidden=true;storyEditorHost.querySelector(".tikoraMediaEditor")?.classList.remove("isStoryEffectsOpen")}renderEmojiGroup("smileys");emojiSheet.hidden=false;emojiSheet.classList.add("isOpen");emojiSheet.style.display="block"};
 const hideEmojiSheet=()=>{emojiSheet.hidden=true;emojiSheet.classList.remove("isOpen");emojiSheet.style.removeProperty("display")};
 d.querySelectorAll("[data-emoji-category]").forEach(b=>b.onclick=()=>{d.querySelectorAll("[data-emoji-category]").forEach(x=>x.classList.toggle("active",x===b));renderEmojiGroup(b.dataset.emojiCategory)});
 d.querySelector("#closeEmojiSheet").onclick=hideEmojiSheet;
 d.querySelector("#storyStickerTool").onclick=showEmojiSheet;
 d.querySelector("#changeStoryMusic").onclick=showMusicSheet;
 d.querySelector("#closeMusicSheet").onclick=hideMusicSheet;
 d.querySelector("#storyEffectsTool").onclick=()=>{hideMusicSheet();hideEmojiSheet();const panel=storyEditorHost?.querySelector(".tikoraMediaEditor");if(!panel){toast("Efekt paneli yüklenemedi");return}storyEffectsOpen=!storyEffectsOpen;if(storyEffectsOpen){storyEditorHost.hidden=false;storyEditorHost.removeAttribute("hidden");storyEditorHost.style.setProperty("display","block","important");panel.hidden=false;panel.removeAttribute("hidden");panel.classList.add("isStoryEffectsOpen");panel.style.setProperty("display","block","important");panel.style.setProperty("visibility","visible","important");panel.style.setProperty("pointer-events","auto","important");panel.querySelectorAll("[data-filter]").forEach(button=>button.style.setProperty("pointer-events","auto","important"));panel.querySelectorAll("[data-preview-filter]").forEach(thumb=>{thumb.style.backgroundImage=mediaPreviewUrl?`url("${mediaPreviewUrl}")`:"none";thumb.style.filter=tikoraImageFilterCss({preset:thumb.dataset.previewFilter,brightness:100,contrast:100,saturation:100,blur:0})})}else{storyEditorHost.hidden=true;storyEditorHost.setAttribute("hidden","");storyEditorHost.style.removeProperty("display");panel.classList.remove("isStoryEffectsOpen")}};

 d.querySelector("#storyMoreTools").onclick=()=>{const tools=d.querySelector("#igStoryExtras");if(tools){tools.hidden=!tools.hidden}if(storyEditorHost){storyEditorHost.hidden=!storyEditorHost.hidden;if(!storyEditorHost.hidden)storyEditorHost.scrollIntoView({block:"nearest",behavior:"smooth"})}};
 d.querySelector("#storyEditorDone").onclick=()=>{textInput.blur();toast("Düzenleme hazır")};
 d.querySelector("#storyAudienceEveryone").onclick=()=>{d.querySelectorAll(".igStoryAudience").forEach(x=>x.classList.remove("selected"));d.querySelector("#storyAudienceEveryone").classList.add("selected")};
 d.querySelector("#storyAudienceClose").onclick=()=>{d.querySelectorAll(".igStoryAudience").forEach(x=>x.classList.remove("selected"));d.querySelector("#storyAudienceClose").classList.add("selected");toast("Yakın arkadaşlar hedefi görünüm olarak seçildi; paylaşım gizliliği henüz ayrı uygulanmıyor")};
 textInput.oninput=renderPreview;colorInput.oninput=renderPreview;
 musicInput.onchange=()=>{selectedCatalogTrack=null;if(musicPreviewUrl)URL.revokeObjectURL(musicPreviewUrl);musicPreviewUrl=null;if(musicInput.files?.[0]?.type.startsWith("audio/")){musicPreviewUrl=URL.createObjectURL(musicInput.files[0]);renderMusicPreview()}else{musicInput.value="";toast("Geçerli bir ses dosyası seç")}};
 d.querySelector("#closeStoryComposer").onclick=()=>d.close();d.addEventListener("close",()=>{stopStoryCamera();if(catalogPreviewAudio){catalogPreviewAudio.pause();catalogPreviewAudio.src="";catalogPreviewAudio=null}catalogPreviewRow=null;if(mediaPreviewUrl)URL.revokeObjectURL(mediaPreviewUrl);if(musicPreviewUrl)URL.revokeObjectURL(musicPreviewUrl);d.remove()});
 publish.onclick=async()=>{
  let mediaFile=mediaInput.files?.[0]||null;const musicFile=musicInput.files?.[0]||null,catalogTrack=selectedCatalogTrack,overlay=textInput.value.trim(),color=colorInput.value;
  if(!mediaFile&&!overlay){toast("Bir fotoğraf, video veya hikâye yazısı ekle");return}
  if(mediaFile&&mediaFile.size>100*1024*1024){toast("Medya dosyası 100 MB sınırını aşıyor");return}
  if(musicFile&&musicFile.size>20*1024*1024){toast("Müzik dosyası 20 MB sınırını aşıyor");return}
  publish.disabled=true;publish.textContent="Yükleniyor…";const stamp=Date.now();let mediaPath=null,musicPath=null,mediaUrl="",musicUrl="";
  try{
   const uploads=[];
   if(mediaFile){if(mediaFile.type.startsWith("image/")){try{mediaFile=await tikoraRenderImage(mediaFile,storyEditorState||{})}catch(effectError){throw new Error("Hikâye efekti uygulanamadı: "+(effectError?.message||"Fotoğraf işlenemedi"))}}const ext=(mediaFile.name.split(".").pop()||"bin").toLowerCase();mediaPath=user.id+"/stories/"+stamp+"-media."+ext;uploads.push(client.storage.from("media").upload(mediaPath,mediaFile,{contentType:mediaFile.type,upsert:false}).then(up=>{if(up.error)throw up.error;mediaUrl=client.storage.from("media").getPublicUrl(mediaPath).data.publicUrl}))}
   if(musicFile){const ext=(musicFile.name.split(".").pop()||"mp3").toLowerCase();musicPath=user.id+"/stories/"+stamp+"-music."+ext;uploads.push(client.storage.from("media").upload(musicPath,musicFile,{contentType:musicFile.type,upsert:false}).then(up=>{if(up.error)throw up.error;musicUrl=client.storage.from("media").getPublicUrl(musicPath).data.publicUrl}))}else if(catalogTrack){musicUrl=catalogTrack.url}
   await Promise.all(uploads);
   const musicAttribution=catalogTrack?catalogTrack.title+" | Sanatçı: "+catalogTrack.artist+" | Lisans: "+catalogTrack.license+" | Kaynak: "+catalogTrack.source:musicFile?.name||null;
   const payload={user_id:user.id,media_url:mediaUrl,media_type:mediaFile?(mediaFile.type.startsWith("video/")?"video":"image"):"text",expires_at:new Date(Date.now()+86400000).toISOString(),text_overlay:overlay||null,text_color:color,text_position_x:storyTextX,text_position_y:storyTextY,music_url:musicUrl||null,music_name:null};
   const result=await client.from("stories").insert(payload);if(result.error)throw result.error;toast("Hikâyen paylaşıldı");d.close();loadStories();
  }catch(e){if(mediaPath)await client.storage.from("media").remove([mediaPath]).catch(()=>{});if(musicPath)await client.storage.from("media").remove([musicPath]).catch(()=>{});safeErr(e);publish.disabled=false;publish.textContent="Tekrar dene"}
 };
}
async function viewStory(id){
 const {data:s,error}=await client.from("stories").select("*").eq("id",id).single();if(error){safeErr(error);return}
 const {data:storyProfile,error:profileError}=await client.from("profiles").select("username,avatar_url,allow_story_replies").eq("id",s.user_id).maybeSingle();if(profileError){safeErr(profileError);return}
 await client.from("story_views").upsert({story_id:id,viewer_id:user.id},{onConflict:"story_id,viewer_id"});
 const canReply=s.user_id!==user.id&&storyProfile?.allow_story_replies!==false;
 const [likesResult,mineLikeResult,commentsResult,interactionResult]=await Promise.all([
  client.from("story_likes").select("user_id").eq("story_id",id),
  client.from("story_likes").select("id").eq("story_id",id).eq("user_id",user.id).maybeSingle(),
  client.from("story_comments").select("id,user_id,body,created_at").eq("story_id",id).order("created_at",{ascending:true}).limit(100),
  client.from("story_interactions").select("id,interaction_type,prompt,options,owner_id").eq("story_id",id).maybeSingle()
 ]);
 if(likesResult.error||mineLikeResult.error||commentsResult.error||interactionResult.error){safeErr(likesResult.error||mineLikeResult.error||commentsResult.error||interactionResult.error);return}
 const storyInteraction=interactionResult.data;
 const commentRows=commentsResult.data||[],commentIds=[...new Set(commentRows.map(x=>x.user_id))];let commentPeople=[];
 if(commentIds.length){const people=await client.from("profiles").select("id,username").in("id",commentIds);if(people.error){safeErr(people.error);return}commentPeople=people.data||[]}
 const commentNames=Object.fromEntries(commentPeople.map(p=>[p.id,p.username])),liked=!!mineLikeResult.data,likeCount=(likesResult.data||[]).length;
 const mediaMarkup=s.media_type==="video"&&s.media_url?'<video controls autoplay playsinline preload="metadata" src="'+esc(s.media_url)+'"></video>':s.media_type==="image"&&s.media_url?'<img src="'+esc(s.media_url)+'" alt="Hikâye">':'';
 const overlayMarkup=s.text_overlay?'<div class="storyViewerOverlay" style="color:'+esc(s.text_color||"#ffffff")+' ;left:'+Math.max(5,Math.min(95,Number(s.text_position_x??50)))+'%;top:'+Math.max(5,Math.min(95,Number(s.text_position_y??50)))+'%">'+esc(s.text_overlay).replace(/\n/g,"<br>")+'</div>':'';
 const musicMarkup=s.music_url?'<audio class="storyViewerAudio" autoplay loop playsinline preload="auto" src="'+esc(s.music_url)+'"></audio>':'';
 const commentMarkup=commentRows.map(c=>'<div class="storyCommentRow"><b>@'+esc(commentNames[c.user_id]||"kullanıcı")+'</b><span>'+esc(c.body)+'</span></div>').join("")||'<p class="storyCommentsEmpty">Henüz yorum yok.</p>';
 const d=document.createElement("dialog");d.className="storyViewerDialog";
 const storyTime=s.created_at?new Date(s.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"}):"";
 const avatarMarkup=storyProfile?.avatar_url?'<img class="storyViewerAvatar" src="'+esc(storyProfile.avatar_url)+'" alt="">':'<span class="storyViewerAvatar storyViewerAvatarFallback">'+esc((storyProfile?.username||"T").slice(0,1).toUpperCase())+'</span>';
 d.innerHTML='<div class="storyViewerProgress"><i></i></div><div class="storyViewerHead">'+avatarMarkup+'<b>@'+esc(storyProfile?.username||"kullanıcı")+'</b><small>'+esc(storyTime)+'</small>'+'<button type="button" id="closeStoryViewer">×</button></div><button type="button" class="storyViewerNav storyViewerPrev" aria-label="Önceki hikâye"></button><div class="storyViewerStage">'+mediaMarkup+overlayMarkup+'</div><button type="button" class="storyViewerNav storyViewerNext" aria-label="Sonraki hikâye"></button>'+musicMarkup+'<div class="storyViewerBottom"><span id="storyLikeCount">'+likeCount+' beğeni</span><div class="storyViewerActions"><button type="button" id="storyLikeButton" aria-pressed="'+String(liked)+'">'+(liked?"♥":"♡")+'</button>'+(canReply?'<div class="storyReplyComposer"><input id="storyReply" placeholder="Mesaj gönder…"><button type="button" id="sendStoryReply">Gönder</button></div>':'')+'</div>'+(s.user_id===user.id?'<button type="button" id="deleteStory" class="storyViewerDelete">Hikâyeyi sil</button>':'')+'</div><section class="storyViewerComments"><div id="storyCommentsList">'+commentMarkup+'</div><div class="storyCommentComposer"><input id="newStoryComment" maxlength="1000" placeholder="Yorum yaz…"><button type="button" id="sendStoryComment">Gönder</button></div></section>';
 document.body.appendChild(d);d.showModal();
 const storyProgress=d.querySelector(".storyViewerProgress i");let storyProgressTimer=null;const storyDuration=s.media_type==="video"?15000:5000;let storyStarted=Date.now();
 const stopStoryProgress=()=>{if(storyProgressTimer)clearInterval(storyProgressTimer);storyProgressTimer=null};
 const startStoryProgress=()=>{stopStoryProgress();storyStarted=Date.now();storyProgressTimer=setInterval(()=>{const pct=Math.min(100,(Date.now()-storyStarted)/storyDuration*100);if(storyProgress)storyProgress.style.width=pct+"%";if(pct>=100){stopStoryProgress();d.querySelector(".storyViewerNext")?.click()}},80)};
 const storyListResult=await client.from("stories").select("id").eq("user_id",s.user_id).order("created_at",{ascending:true});const storyIds=(storyListResult.data||[]).map(x=>x.id);const storyIndex=storyIds.indexOf(id);
 const navigateStory=direction=>{const next=storyIds[storyIndex+direction];if(next){stopStoryProgress();d.close();viewStory(next)}};
 d.querySelector(".storyViewerPrev").onclick=()=>navigateStory(-1);d.querySelector(".storyViewerNext").onclick=()=>navigateStory(1);
 d.querySelector(".storyViewerStage").addEventListener("click",event=>{const rect=event.currentTarget.getBoundingClientRect();navigateStory(event.clientX<rect.left+rect.width/2?-1:1)});
 const storyVideo=d.querySelector(".storyViewerStage video");if(storyVideo){storyVideo.addEventListener("ended",()=>navigateStory(1));storyVideo.addEventListener("play",stopStoryProgress);storyVideo.addEventListener("pause",startStoryProgress)}else startStoryProgress();
 const storyAudio=d.querySelector(".storyViewerAudio");if(storyAudio){storyAudio.volume=0.85;storyAudio.play().catch(()=>{const resumeStoryAudio=()=>storyAudio.play().catch(()=>{});d.querySelector(".storyViewerStage")?.addEventListener("pointerdown",resumeStoryAudio,{once:true})})}d.querySelector("#closeStoryViewer").onclick=()=>d.close();
 const stage=d.querySelector(".storyViewerStage");
 (Array.isArray(s.story_elements)?s.story_elements:[]).forEach(element=>{
  const chip=document.createElement(element.type==="location"?"a":"span");
  chip.className="storyViewerSticker";
  if(element.type==="location"){chip.href=element.url;chip.target="_blank";chip.rel="noopener";chip.textContent="📍 "+(element.text||"Konum")}
  else if(element.type==="sticker")chip.textContent=element.text;
  if(chip.textContent)stage.appendChild(chip);
 });
 if(storyInteraction){
  const card=document.createElement("section");card.className="storyInteractionCard";
  const heading=document.createElement("b");heading.textContent=storyInteraction.interaction_type==="poll"?"📊 Anket":"❓ Soru";
  const prompt=document.createElement("p");prompt.textContent=storyInteraction.prompt;card.append(heading,prompt);
  const controls=document.createElement("div");controls.className="storyInteractionChoices";card.appendChild(controls);
  const submit=async value=>{
   const response=String(value||"").trim();if(!response){toast("Bir cevap gir veya seçenek seç");return}
   controls.querySelectorAll("button,input").forEach(control=>control.disabled=true);
   const saved=await client.from("story_interaction_responses").insert({interaction_id:storyInteraction.id,user_id:user.id,response_text:response});
   if(saved.error){controls.querySelectorAll("button,input").forEach(control=>control.disabled=false);safeErr(saved.error);return}
   controls.innerHTML="";const thanks=document.createElement("p");thanks.textContent="Yanıtın kaydedildi. Teşekkürler!";controls.appendChild(thanks);
  };
  if(storyInteraction.owner_id!==user.id){
   if(storyInteraction.interaction_type==="poll"){(storyInteraction.options||[]).forEach(option=>{const button=document.createElement("button");button.type="button";button.textContent=option;button.onclick=()=>submit(option);controls.appendChild(button)})}
   else{const input=document.createElement("input");input.maxLength=500;input.placeholder="Cevabını yaz…";const button=document.createElement("button");button.type="button";button.textContent="Gönder";button.onclick=()=>submit(input.value);controls.append(input,button)}
  }else{const own=document.createElement("p");own.textContent="Bu etkileşim senin hikâyende.";controls.appendChild(own)}
  d.querySelector(".storyViewerStage").after(card);
 }

 d.querySelector("#storyLikeButton").onclick=async()=>{
  const button=d.querySelector("#storyLikeButton");button.disabled=true;const wasOn=button.getAttribute("aria-pressed")==="true";
  const result=wasOn?await client.from("story_likes").delete().eq("story_id",id).eq("user_id",user.id):await client.from("story_likes").insert({story_id:id,user_id:user.id});
  button.disabled=false;if(result.error){safeErr(result.error);return}
  const next=!wasOn;button.setAttribute("aria-pressed",String(next));button.textContent=next?"♥ Beğenildi":"♡ Beğen";
  d.querySelector("#storyLikeCount").textContent=Math.max(0,likeCount+(next?1:-1))+" beğeni";toast(next?"Hikâye beğenildi":"Beğeni kaldırıldı");
 };
 d.querySelector("#sendStoryComment").onclick=async()=>{
  const input=d.querySelector("#newStoryComment"),body=input.value.trim();if(!body)return;const button=d.querySelector("#sendStoryComment");button.disabled=true;
  const result=await client.from("story_comments").insert({story_id:id,user_id:user.id,body});button.disabled=false;if(result.error){safeErr(result.error);return}
  const list=d.querySelector("#storyCommentsList"),empty=list.querySelector(".storyCommentsEmpty");if(empty)empty.remove();
  const row=document.createElement("div");row.className="storyCommentRow";const author=document.createElement("b");author.textContent="@"+(profile?.username||"sen");const content=document.createElement("span");content.textContent=body;row.append(author,content);list.appendChild(row);input.value="";toast("Yorumun paylaşıldı");
 };
 const reply=d.querySelector("#sendStoryReply");
 if(reply)reply.onclick=async()=>{const body=d.querySelector("#storyReply").value.trim();if(!body)return;if(!(await canMessagePeer(s.user_id)))return;const r=await client.from("messages").insert({sender_id:user.id,receiver_id:s.user_id,body:"Hikâyeye yanıt: "+body});if(r.error)safeErr(r.error);else{toast("Hikâye yanıtın gönderildi");d.querySelector("#storyReply").value=""}};
 const del=d.querySelector("#deleteStory");
 if(del)del.onclick=async()=>{if(!confirm("Hikâyeyi silmek istiyor musun?"))return;const r=await client.from("stories").delete().eq("id",id).eq("user_id",user.id);if(r.error)safeErr(r.error);else{toast("Hikâye silindi");d.close();loadStories()}};
 d.addEventListener("close",()=>d.remove());
}
function setAuthMode(mode){const register=mode==="register";$("usernameField").hidden=!register;$("signIn").hidden=register;$("resetPassword").hidden=register;$("signUp").hidden=!register;$("emailOtpPanel").hidden=true;$("emailOtp").value="";$("authIdentifierLabel").textContent=register?"E-posta adresi":"Kullanıcı adı";$("email").type=register?"email":"text";$("email").placeholder=register?"ornek@mail.com":"Kullanıcı adını gir";$("email").autocomplete=register?"email":"username";$("showLogin").classList.toggle("authModeActive",!register);$("showRegister").classList.toggle("authModeActive",register);$("showLogin").classList.toggle("secondary",register);$("showRegister").classList.toggle("secondary",!register);$("password").autocomplete=register?"new-password":"current-password";$("authMsg").textContent=register?"E-posta, şifre ve kullanıcı adını gir. E-postana doğrulama kodu göndereceğiz.":"Kullanıcı adın ve şifrenle giriş yap."}
$("showLogin").onclick=()=>setAuthMode("login");$("showRegister").onclick=()=>setAuthMode("register");
$("signUp").onclick=async()=>{const email=$("email").value.trim(),password=$("password").value,username=$("username").value.trim();if(!email||!email.includes("@")||password.length<6||username.length<3){$("authMsg").textContent="Geçerli e-posta, en az 6 karakter şifre ve en az 3 karakter kullanıcı adı gir.";return}const {data,error}=await client.auth.signUp({email,password,options:{data:{username}}});if(error){$("authMsg").textContent=error.message;return}if(data.session){user=data.user;await afterAuth()}else{$("emailOtpPanel").hidden=false;$("signUp").hidden=true;$("authMsg").textContent="6 haneli doğrulama kodunu e-postana gönderdik. Gelen kodu aşağıya yaz."}};
$("verifyEmailOtp").onclick=async()=>{const email=$("email").value.trim(),token=$("emailOtp").value.trim();if(!email||!/^[0-9]{6}$/.test(token)){$("authMsg").textContent="E-posta adresini ve 6 haneli doğrulama kodunu gir.";return}const {data,error}=await client.auth.verifyOtp({email,token,type:"email"});if(error){$("authMsg").textContent=error.message;return}user=data.user;await afterAuth()};
if($("resetPassword"))$("resetPassword").onclick=resetPassword;

$("notificationsBtn").onclick=async()=>{if(!user)return;try{const {error}=await client.from("notifications").update({is_read:true}).eq("user_id",user.id).or("is_read.eq.false,is_read.is.null");if(error)throw error;await refreshNotificationCount();showScreen("notifications");}catch(e){safeErr(e);showScreen("notifications");}};
$("friendRequestsFromHeart").onclick=showFriendRequests;
if($("dmGroupCreate"))$("dmGroupCreate").onclick=createChatGroup;
if($("dmRequests"))$("dmRequests").onclick=showMessageRequests;
if($("dmSearchFocus"))$("dmSearchFocus").onclick=()=>{$("dmSearch")?.focus();$("dmSearch")?.scrollIntoView({behavior:"smooth",block:"nearest"})};
if($("dmSearch"))$("dmSearch").addEventListener("input",filterInboxThreads);
$("profileMenuBtn").onclick=()=>{const d=document.createElement("dialog");d.className="profileMenuDialog";d.innerHTML='<div class="profileMenuHead"><b>Menü</b><button type="button" id="closeProfileMenu">×</button></div><button data-menu-action="saved">▣　Kaydedilenler <span>›</span></button><button data-menu-action="archive">◷　Arşiv <span>›</span></button><button data-menu-action="settings">☷　Ayarlar ve hareketler <span>›</span></button><button data-menu-action="blocked">⊘　Engellenenler <span>›</span></button><button data-menu-action="logout">↪　Çıkış yap <span>›</span></button>';document.body.appendChild(d);d.showModal();d.querySelector("#closeProfileMenu").onclick=()=>d.close();d.addEventListener("click",e=>{if(e.target===d)d.close()});d.querySelectorAll("[data-menu-action]").forEach(b=>b.onclick=()=>{const x=b.dataset.menuAction;d.__tikoraClosingFromPop=true;d.close();if(x==="saved")showSavedPosts();else if(x==="archive")showArchivedPosts();else if(x==="settings")showScreen("settings");else if(x==="blocked")$("blockedBtn").click();else if(x==="logout")performTikoraLogout()});d.addEventListener("close",()=>d.remove())};
$("savedBtn").onclick=showSavedPosts;$("friendRequestsBtn").onclick=showFriendRequests;$("settingsBtn").onclick=()=>showScreen("settings");$("ordersPaymentsBtn").onclick=()=>showScreen("ordersPayments");$("subscriptionsBtn").onclick=()=>{showScreen("subscriptions");loadBlueTickProduct().catch(error=>{const status=$("blueTickPurchaseStatus");if(status)status.textContent=error.message||"Google Play ürünü şu anda yüklenemedi.";});};document.querySelectorAll("[data-billing-back]").forEach(b=>b.onclick=()=>showScreen("profile"));
const TIKORA_BLUE_TICK_PRODUCT_ID = "tikora_blue_tick";
const TIKORA_BLUE_TICK_LEGACY_ID = "tikora_blue_tick_lifetime";
const tikoraBlueTickProducts = new Map();
async function loadBlueTickProduct(){
 const status=$("blueTickPurchaseStatus");
 const support=await NativePurchases.isBillingSupported();
 if(!support.isBillingSupported)throw new Error("Satın alma yalnızca Google Play üzerinden yüklenmiş Android uygulamasında kullanılabilir.");
 const result=await NativePurchases.getProducts({productIdentifiers:[TIKORA_BLUE_TICK_PRODUCT_ID],productType:PURCHASE_TYPE.SUBS});
 for(const product of (result.products||[])){const plan=product.identifier||product.planIdentifier||product.basePlanId;if(plan==="monthly"||plan==="yearly")tikoraBlueTickProducts.set(plan,product);}
 for(const plan of ["monthly","yearly"]){const product=tikoraBlueTickProducts.get(plan);const price=$(plan==="monthly"?"blueTickMonthlyPrice":"blueTickYearlyPrice");if(price)price.textContent=product?.priceString||"Google Play'de kullanılamıyor";}
 if(!tikoraBlueTickProducts.size)throw new Error("Google Play'de tikora_blue_tick ürünü ve monthly/yearly temel planları bulunamadı.");
 if(status)status.textContent="Google Play abonelikleri yüklendi. Ödeme sunucuda doğrulanır.";return tikoraBlueTickProducts;
}
async function verifyTikoraBlueTickSubscription(token,plan){
 const {data,error}=await client.functions.invoke("blue-tick-subscription-verify",{body:{product_id:TIKORA_BLUE_TICK_PRODUCT_ID,base_plan_id:plan,purchase_token:token}});
 if(error||!data?.success||!data?.verified)throw new Error(data?.message||data?.error||error?.message||"Google Play abonelik doğrulaması başarısız.");
 window.tikoraBlueTickAdFree=!!data.ad_free;window.dispatchEvent(new CustomEvent("tikora:adfree",{detail:{active:window.tikoraBlueTickAdFree}}));const profileBox=$("myProfile");if(profileBox)profileBox.dataset.loaded="0";return data;
}
async function purchaseTikoraBlueTick(plan){
 const button=document.querySelector('[data-blue-tick-plan="'+plan+'"]'),status=$("blueTickPurchaseStatus");
 if(!user){if(status)status.textContent="Önce TIKORA hesabına giriş yap.";return;}if(!["monthly","yearly"].includes(plan))return;if(button)button.disabled=true;
 try{const products=tikoraBlueTickProducts.size?tikoraBlueTickProducts:await loadBlueTickProduct();const product=products.get(plan);if(!product)throw new Error("Seçilen plan Google Play'de bulunamadı.");
 if(status)status.textContent="Google Play ödeme ekranı açılıyor…";
 const transaction=await NativePurchases.purchaseProduct({productIdentifier:TIKORA_BLUE_TICK_PRODUCT_ID,productType:PURCHASE_TYPE.SUBS,planIdentifier:product.identifier||plan,...(product.offerToken?{offerToken:product.offerToken}:{}),quantity:1,autoAcknowledgePurchases:false});
 if(!transaction?.purchaseToken)throw new Error("Google Play satın alma belirteci alınamadı.");
 if(status)status.textContent="Abonelik Google Play sunucularında doğrulanıyor…";const data=await verifyTikoraBlueTickSubscription(transaction.purchaseToken,plan);await loadProfile();
 if(status)status.textContent=data.acknowledged?"Abonelik aktif. Mavi tik açıldı, reklamlar kapatıldı.":"Abonelik doğrulandı; Google Play onayı bekleniyor.";toast("Mavi tik aboneliğin etkinleştirildi.");
 }catch(error){console.error("TIKORA mavi tik aboneliği:",error);if(status)status.textContent=error?.message||"Abonelik başlatılamadı.";toast(error?.message||"Abonelik başlatılamadı.");}finally{if(button)button.disabled=false;}
}
document.querySelectorAll("[data-blue-tick-plan]").forEach(b=>b.addEventListener("click",()=>purchaseTikoraBlueTick(b.dataset.blueTickPlan)));
async function restoreTikoraBlueTickPurchase(){
 const button=$("restoreBlueTickBtn"),status=$("blueTickPurchaseStatus");if(!user){if(status)status.textContent="Önce giriş yap.";return;}if(button)button.disabled=true;
 try{const [{purchases:subs},{purchases:legacy}]=await Promise.all([NativePurchases.getPurchases({productType:PURCHASE_TYPE.SUBS}),NativePurchases.getPurchases({productType:PURCHASE_TYPE.INAPP})]);
 const item=(subs||[]).find(x=>x.productIdentifier===TIKORA_BLUE_TICK_PRODUCT_ID&&x.purchaseToken);
 if(item){const plan=item.planIdentifier||item.product?.identifier||item.basePlanId||"monthly";const data=await verifyTikoraBlueTickSubscription(item.purchaseToken,plan==="yearly"?"yearly":"monthly");await loadProfile();if(status)status.textContent=data.ad_free?"Abonelik aktif; reklamlar kapalı.":"Abonelik durumu doğrulandı.";return;}
 const old=(legacy||[]).find(x=>x.productIdentifier===TIKORA_BLUE_TICK_LEGACY_ID&&x.purchaseToken);
 if(old){const {data,error}=await client.functions.invoke("blue-tick-verify",{body:{product_id:TIKORA_BLUE_TICK_LEGACY_ID,purchase_token:old.purchaseToken}});if(error||!data?.success)throw new Error(data?.message||data?.error||"Eski satın alma doğrulanamadı.");await loadProfile();if(status)status.textContent="Eski kalıcı mavi tik satın alman korundu.";return;}
 throw new Error("Geri yüklenecek mavi tik aboneliği bulunamadı.");
 }catch(error){if(status)status.textContent=error?.message||"Geri yükleme başarısız.";toast(error?.message||"Abonelik doğrulanamadı.");}finally{if(button)button.disabled=false;}
}
$("restoreBlueTickBtn")?.addEventListener("click",restoreTikoraBlueTickPurchase);
async function refreshTikoraAppIntegrity(){
 if(!user?.id||Capacitor.getPlatform()!=="android")return;
 try{
  const challenge=await client.functions.invoke("tikora-app-integrity",{body:{action:"challenge"}});
  if(challenge.error||!challenge.data?.nonce)throw new Error(challenge.data?.error||challenge.error?.message||"Bütünlük doğrulama isteği alınamadı.");
  const proof=await TikoraIntegrity.requestIntegrityToken({nonce:challenge.data.nonce});
  if(!proof?.token)throw new Error("Google Play bütünlük belirteci alınamadı.");
  const info=await App.getInfo().catch(()=>({version:""}));
  const result=await client.functions.invoke("tikora-app-integrity",{
   body:{action:"verify",nonce:challenge.data.nonce,integrity_token:proof.token,app_version:info?.version||""}
  });
  if(result.error||!result.data?.success)throw new Error(result.data?.error||result.error?.message||"Uygulama bütünlüğü doğrulanamadı.");
  window.tikoraAppIntegrity= result.data;
  if(!result.data.trusted)console.warn("TIKORA güvenlik uyarısı:",result.data.event,result.data.app_recognition,result.data.device_integrity);
 }catch(error){
  // Keep the social app usable while the server records/diagnoses Play Integrity setup failures.
  console.warn("TIKORA cihaz bütünlüğü doğrulaması tamamlanamadı:",error?.message||error);
 }
}

async function refreshTikoraSubscriptionEntitlement(){
 if(!user?.id)return;
 try{
  let purchases=[];
  try{const result=await NativePurchases.getPurchases({productType:PURCHASE_TYPE.SUBS});purchases=result.purchases||[];}catch(error){console.warn("Google Play abonelik listesi alınamadı; sunucu kaydı kullanılacak.",error);}
  const item=purchases.find(x=>x.productIdentifier===TIKORA_BLUE_TICK_PRODUCT_ID&&x.purchaseToken);
  if(item){
   const plan=item.planIdentifier||item.product?.identifier||item.basePlanId||"monthly";
   await verifyTikoraBlueTickSubscription(item.purchaseToken,plan==="yearly"?"yearly":"monthly");
  }else{
   const {data,error}=await client.functions.invoke("blue-tick-subscription-verify",{body:{action:"status"}});
   if(error||!data?.success)throw new Error(data?.error||error?.message||"Abonelik durumu sunucudan alınamadı.");
   window.tikoraBlueTickAdFree=!!data.ad_free;
   window.dispatchEvent(new CustomEvent("tikora:adfree",{detail:{active:window.tikoraBlueTickAdFree}}));
   const profileBox=$("myProfile");if(profileBox)profileBox.dataset.loaded="0";
  }
 }catch(error){console.warn("Abonelik durumu yenilenemedi:",error);}
}
document.querySelectorAll("[data-premium-plan]").forEach(b=>b.addEventListener("click",()=>toast("Mavi Tik aboneliği paketlerinden birini seç.")));
if($("settingsBack"))$("settingsBack").onclick=()=>showScreen("profile");
$("saveSettings").onclick=async()=>{const patch={user_id:user.id,private_account:$("privateAccount").checked,allow_messages:$("allowMessages").checked,notifications_enabled:$("notificationsEnabled").checked,updated_at:new Date().toISOString()};const {error}=await client.from("user_settings").upsert(patch,{onConflict:"user_id"});if(error){$("settingsStatus").textContent=error.message;return}const r=await client.from("profiles").update({is_private:patch.private_account,allow_messages:patch.allow_messages}).eq("id",user.id);$("settingsStatus").textContent=r.error?r.error.message:"Ayarlar kaydedildi.";if(profile){profile.is_private=patch.private_account;profile.allow_messages=patch.allow_messages}};
$("blockedBtn").onclick=()=>openBlockedAccounts();

const SETTINGS_GROUPS=[{title:"Hesabın",items:[["accounts","Hesaplar Merkezi"],["coins","Jeton satın al / Cüzdanım"],["privacy","Hesap gizliliği"],["status","Hesap Durumu"],["verification","Doğrulanmış hesap"],["accountTools","Hesap türü ve araçları"]]},{title:"Güvenlik ve moderasyon",items:[["security","Parmak izi, yüz veya telefon kilidi"]]},{title:"TIKORA'yı nasıl kullanıyorsun?",items:[["saved","Kaydedilenler"],["archive","Arşiv"],["activity","Hareketlerin"],["notifications","Bildirimler"],["time","Zaman yönetimi"],["favorites","Favoriler"]]},{title:"İçeriklerini kimler görebilir?",items:[["closeFriends","Yakın Arkadaşlar"],["blocked","Engellenenler"],["muted","Sessize alınan hesaplar"],["restricted","Kısıtlananlar"],["story","Hikâye, canlı yayın ve konum"]]},{title:"Başkalarının seninle etkileşimleri",items:[["messages","Mesajlar ve hikâye yanıtları"],["tags","Etiketler ve bahsetmeler"],["comments","Yorumlar"],["sharing","Paylaşım"],["limits","Etkileşimleri sınırla"],["hiddenWords","Gizlenen Sözcükler"],["invite","Arkadaşları takip et ve davet et"],["friendsActivity","Arkadaşlar akışındaki hareketler"],["crossShare","Çapraz paylaşım"]]},{title:"Neler görüyorsun?",items:[["content","İçerik tercihleri"],["likes","Beğenme ve paylaşım sayıları"]]},{title:"Uygulaman ve medya",items:[["appearance","Görünüm"],["permissions","Cihaz izinleri"],["downloads","Arşivleme ve indirme"],["accessibility","Erişilebilirlik"],["language","Dil ve çeviriler"],["data","Veri kullanımı ve medya kalitesi"],["sitePermissions","Uygulama internet sitesi izinleri"]]},{title:"TIKORA Reklam Sistemi",items:[["adCenter","Reklam merkezi","Reklam sistemini aç"],["advertiserApply","Reklam veren başvurusu","İşletme hesabı başvurusu"],["adCampaign","Kampanya oluşturma","Reklam kampanyalarını yönet"],["adWallet","Reklam bakiyesi ve kampanyalarım","Cüzdan ve kampanya durumları"]]},{title:"İşletme ve reklam",items:[["adPromotion","Reklam ve tanıtım","Reklamlarını ve tanıtım seçeneklerini yönet"]]},{title:"Daha fazla bilgi ve destek",items:[["family","Aile Merkezi"],["subscriptions","Abonelikler"],["orders","Siparişler ve ödemeler"],["help","Yardım"],["metaAi","TIKORA destek"],["privacyCenter","Gizlilik Merkezi"],["deleteAccount","Hesabımı sil"],["about","Hakkında"]]}];
let tikoraUsageTimer=null;function startTikoraUsageTracking(){if(tikoraUsageTimer)clearInterval(tikoraUsageTimer);let last=Date.now();tikoraUsageTimer=setInterval(()=>{if(!user)return;const now=Date.now();if(document.visibilityState==="visible"){const delta=Math.max(0,Math.round((now-last)/1000)),key="tikora_usage_"+user.id+"_"+new Date().toISOString().slice(0,10);const total=(Number(localStorage.getItem(key))||0)+delta;localStorage.setItem(key,String(total));if(userPrefs.daily_limit_minutes&&total>=userPrefs.daily_limit_minutes*60&&!window.tikoraLimitWarned){window.tikoraLimitWarned=true;toast("Günlük TIKORA kullanım sınırına ulaştın")}}last=now},60000)}
async function loadUserPrefs(){const r=await client.from("user_settings").select("preferences,notifications_enabled,dark_mode").eq("user_id",user.id).maybeSingle();if(!r.error&&r.data){if(r.data.preferences)userPrefs=Object.assign(userPrefs,r.data.preferences);userPrefs.notifications_enabled=r.data.notifications_enabled!==false;userPrefs.dark_mode=r.data.dark_mode===true}applyUserPrefs()}
async function saveUserPrefs(){const r=await client.from("user_settings").upsert({user_id:user.id,preferences:userPrefs,updated_at:new Date().toISOString()},{onConflict:"user_id"});if(r.error){safeErr(r.error);return false}applyUserPrefs();return true}
function applyUserPrefs(){document.body.classList.toggle("tikora-large-text",!!userPrefs.large_text);document.body.classList.toggle("tikora-high-contrast",!!userPrefs.high_contrast);document.body.classList.toggle("tikora-reduce-motion",!!userPrefs.reduce_motion);document.body.classList.toggle("tikora-hide-counts",!!userPrefs.hide_like_counts);document.body.classList.toggle("tikora-dark-mode",!!userPrefs.dark_mode)}
const TIKORA_DEVICE_ACCOUNTS_KEY="tikora_device_accounts_v1";
function readDeviceAccounts(){try{return JSON.parse(localStorage.getItem(TIKORA_DEVICE_ACCOUNTS_KEY)||"[]")}catch(e){return[]}}
async function rememberDeviceAccount(session){
 if(!session?.access_token||!session?.refresh_token||!session?.user?.id)return;
 const rows=readDeviceAccounts().filter(x=>x.user_id!==session.user.id);
 rows.unshift({user_id:session.user.id,username:session.user.user_metadata?.username||session.user.user_metadata?.preferred_username||session.user.email||session.user.phone||"TIKORA hesabı",access_token:session.access_token,refresh_token:session.refresh_token,updated_at:Date.now()});
 try{localStorage.setItem(TIKORA_DEVICE_ACCOUNTS_KEY,JSON.stringify(rows.slice(0,5)))}catch(e){console.warn("Hesap cihaz listesine kaydedilemedi",e)}
}
async function openAccountSwitcher(){
 const d=document.createElement("dialog");d.className="settingsDetailDialog accountSwitchDialog";
 const draw=()=>{
  const rows=readDeviceAccounts();
  d.innerHTML='<div class="settingsDetailHead"><button type="button" data-close>‹</button><b>Hesap değiştir</b></div><div class="settingsDetailBody"><p class="settingsInfo">Bu cihazda kayıtlı TIKORA hesapları</p><div class="deviceAccountList">'+(rows.map(x=>'<button type="button" class="deviceAccountRow" data-switch-account="'+esc(x.user_id)+'"><span class="deviceAccountAvatar">'+esc((x.email||"T").charAt(0).toUpperCase())+'</span><span>'+esc(x.username||x.email||"TIKORA hesabı")+'</span>'+(x.user_id===user?.id?'<b>Şu an açık</b>':'<span>›</span>')+'</button>').join("")||'<p class="settingsInfo">Henüz başka hesap eklenmemiş.</p>')+'</div><button type="button" class="accountAddButton" id="addDeviceAccount">＋ Hesap ekle</button><div id="accountSwitchStatus" class="settingsInfo"></div></div>';
  d.querySelector("[data-close]").onclick=()=>d.close();
  d.querySelectorAll("[data-switch-account]").forEach(b=>b.onclick=async()=>{
   const row=readDeviceAccounts().find(x=>x.user_id===b.dataset.switchAccount);if(!row)return;
   const status=d.querySelector("#accountSwitchStatus");status.textContent="Hesap değiştiriliyor…";
   try{
    const {data,error}=await client.auth.setSession({access_token:row.access_token,refresh_token:row.refresh_token});
    if(error)throw error;
    if(!data?.session)throw new Error("Oturum yenilenemedi. Bu hesabı yeniden eklemen gerekiyor.");
    user=data.session.user;await rememberDeviceAccount(data.session);d.close();await afterAuth();toast("Hesap değiştirildi");
   }catch(e){status.textContent=e.message||"Hesap değiştirilemedi."}
  });
  d.querySelector("#addDeviceAccount").onclick=()=>{
   d.querySelector(".settingsDetailBody").innerHTML='<p class="settingsInfo">Yeni hesabının kullanıcı adı ve şifresiyle giriş yap. Şifren bu uygulamada kaydedilmez.</p><label class="accountFieldLabel">Kullanıcı adı</label><input id="deviceAccountUsername" type="text" autocomplete="username" autocapitalize="none" placeholder="Kullanıcı adın"><label class="accountFieldLabel">Şifre</label><input id="deviceAccountPassword" type="password" autocomplete="current-password" placeholder="Şifren"><button type="button" class="accountAddButton" id="confirmDeviceAccount">Giriş yap ve hesabı ekle</button><button type="button" class="accountBackButton" id="backDeviceAccounts">Geri</button><div id="accountSwitchStatus" class="settingsInfo"></div>';
   d.querySelector("#backDeviceAccounts").onclick=draw;
   d.querySelector("#confirmDeviceAccount").onclick=async()=>{
    const username=d.querySelector("#deviceAccountUsername").value.trim().replace(/^@/,""),password=d.querySelector("#deviceAccountPassword").value,status=d.querySelector("#accountSwitchStatus"),btn=d.querySelector("#confirmDeviceAccount");
    if(!username||!password){status.textContent="Kullanıcı adını ve şifreni gir.";return}
    btn.disabled=true;status.textContent="Hesap ekleniyor…";
    try{
     const current=await client.auth.getSession();if(current.data?.session)await rememberDeviceAccount(current.data.session);
     const {data:loginData,error}=await client.functions.invoke("username-login",{body:{username,password}});
     if(error){let message="Giriş yapılamadı. Kullanıcı adını ve şifreni kontrol et.";try{const detail=await error.context?.json();if(detail?.error)message=detail.error}catch{}throw new Error(message)}
     const session=loginData?.session;
     if(!session?.access_token||!session?.refresh_token)throw new Error("Giriş yanıtında oturum bilgisi bulunamadı.");
     const {data,error:setError}=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
     if(setError)throw setError;
     if(!data?.session)throw new Error("Hesap oturumu açılamadı.");
     user=data.user||data.session.user;await rememberDeviceAccount(data.session);d.close();await afterAuth();toast("Hesap eklendi ve açıldı");
    }catch(e){status.textContent=e.message||"Hesap eklenemedi.";btn.disabled=false}
   };
  };
 };
 document.body.appendChild(d);draw();d.showModal();d.addEventListener("click",e=>{if(e.target===d)d.close()});d.addEventListener("close",()=>d.remove());
}
function renderSettingsHub(filter){filter=filter||"";const hub=$("settingsHub");if(!hub)return;const q=filter.trim().toLocaleLowerCase("tr");let out='<div class="settingsTop"><button id="settingsHubBack">‹</button><h2>Ayarlar ve hareketler</h2></div><input id="settingsSearch" class="settingsSearch" placeholder="Ara" value="'+esc(filter)+'">';SETTINGS_GROUPS.forEach(g=>{const rows=g.items.filter(x=>!q||x[1].toLocaleLowerCase("tr").includes(q));if(!rows.length)return;out+='<section class="settingsGroup"><h3>'+esc(g.title)+'</h3>';rows.forEach(x=>{out+='<button class="settingsRow" data-setting="'+x[0]+'"><span class="settingsGlyph">⚙</span><span class="settingsRowText"><b>'+esc(x[1])+'</b>'+(x[2]?'<small>'+esc(x[2])+'</small>':'')+'</span><span class="settingsChevron">›</span></button>'});out+='</section>'});out+='<button class="settingsAccountSwitch" id="settingsAccountSwitch" type="button">Hesap değiştir</button><button class="settingsLogout" id="settingsLogout">Çıkış yap</button><section class="tikoraInlineSecurity" style="margin:16px 0 8px;padding:18px 16px;background:#17171d;border-radius:16px;color:#fff"><h3 style="margin:0 0 18px;font-size:17px">Güvenlik ve moderasyon</h3><label for="tikoraInlineBiometricToggle" style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span style="display:block"><b style="display:block;font-size:16px">Parmak izi, yüz veya telefon kilidi</b><small style="display:block;margin-top:8px;color:#c8c8d0">TIKORA tekrar açıldığında cihaz doğrulaması ister.</small></span><input id="tikoraInlineBiometricToggle" type="checkbox" style="width:26px;height:26px;accent-color:#19bce8;flex:none"></label><p id="tikoraInlineBiometricStatus" role="status" style="margin:10px 0 0;color:#c8c8d0;font-size:13px"></p></section>';hub.innerHTML=out;$("settingsHubBack").onclick=()=>showScreen("profile");$("settingsSearch").oninput=e=>{const v=e.target.value;renderSettingsHub(v);$("settingsSearch").focus()};hub.querySelectorAll("[data-setting]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await openSettingsItem(b.dataset.setting)}catch(error){console.error("Ayar bölümü açılamadı:",error);toast("Bu ayar açılırken hata oluştu. Tekrar deneyebilirsin.");const active=document.querySelector(".settingsDetailDialog[open] .settingsDetailBody");if(active&&!active.childElementCount){const p=document.createElement("p");p.className="settingsInfo";p.textContent="Bu bölüm şu anda yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.";active.appendChild(p)}}finally{b.disabled=false}});$("settingsAccountSwitch").onclick=openAccountSwitcher;$("settingsLogout").onclick=performTikoraLogout;const biometricToggle=$("tikoraInlineBiometricToggle"),biometricStatus=$("tikoraInlineBiometricStatus");if(biometricToggle){biometricToggle.checked=localStorage.getItem("tikora_biometric_login_v1")==="1";biometricToggle.onchange=async()=>{const desired=biometricToggle.checked;biometricToggle.disabled=true;biometricStatus.textContent=desired?"Cihaz doğrulaması bekleniyor…":"Ayar kapatılıyor…";try{const result=await setTikoraBiometricEnabled(desired);biometricStatus.textContent=result.message;}catch(error){biometricToggle.checked=localStorage.getItem("tikora_biometric_login_v1")==="1";biometricStatus.textContent=error?.message||"Cihaz doğrulaması ayarlanamadı.";}finally{biometricToggle.disabled=false;}};}}
function settingsDialog(title){const d=document.createElement("dialog");d.className="settingsDetailDialog";d.innerHTML='<div class="settingsDetailHead"><button type="button" data-close>‹</button><b>'+esc(title)+'</b></div><div class="settingsDetailBody"></div>';document.body.appendChild(d);d.showModal();d.querySelector("[data-close]").onclick=()=>d.close();d.addEventListener("click",e=>{if(e.target===d)d.close()});d.addEventListener("close",()=>d.remove());return d}
function settingsInfo(d,t){const p=document.createElement("p");p.className="settingsInfo";p.textContent=t;d.querySelector(".settingsDetailBody").appendChild(p)}
function settingsToggle(d,key,label){const r=document.createElement("label");r.className="prefToggle";r.innerHTML='<span>'+esc(label)+'</span><input type="checkbox" '+(userPrefs[key]?"checked":"")+'>';r.querySelector("input").onchange=async e=>{userPrefs[key]=e.target.checked;if(key==="notifications_enabled"){const q=await client.from("user_settings").upsert({user_id:user.id,notifications_enabled:e.target.checked},{onConflict:"user_id"});if(q.error)safeErr(q.error)}await saveUserPrefs()};d.querySelector(".settingsDetailBody").appendChild(r)}
async function managePeople(key,title){const f=await client.from("follows").select("following_id").eq("follower_id",user.id);if(f.error){safeErr(f.error);return}const ids=(f.data||[]).map(x=>x.following_id);let people=[];if(ids.length){const p=await client.from("profiles").select("id,username").in("id",ids);if(p.error){safeErr(p.error);return}people=p.data||[]}const d=settingsDialog(title),body=d.querySelector(".settingsDetailBody");settingsInfo(d,"Takip ettiğin hesaplardan seçim yap. Değişiklikler hesabına kaydedilir.");people.forEach(p=>{const r=document.createElement("label");r.className="peopleSetting";r.innerHTML='<span>@'+esc(p.username)+'</span><input type="checkbox" '+((userPrefs[key]||[]).map(String).includes(String(p.id))?"checked":"")+'>';r.querySelector("input").onchange=async e=>{const s=new Set((userPrefs[key]||[]).map(String));e.target.checked?s.add(String(p.id)):s.delete(String(p.id));userPrefs[key]=Array.from(s);await saveUserPrefs()};body.appendChild(r)});if(!people.length)settingsInfo(d,"Henüz takip ettiğin hesap yok.")}
async function archivePost(id){userPrefs.archive_ids=Array.from(new Set(userPrefs.archive_ids.map(String).concat(String(id))));if(await saveUserPrefs()){toast("Gönderi arşivlendi");await loadFeed(true);loadProfile()}}
async function showArchivedPosts(){
 if(window.tikoraPrefsReady)await window.tikoraPrefsReady.catch(()=>{});
 const ids=Array.isArray(userPrefs.archive_ids)?[...new Set(userPrefs.archive_ids.map(String))]:[];
 const d=settingsDialog("Arşiv"),body=d.querySelector(".settingsDetailBody");
 settingsInfo(d,"Arşivlediğin gönderiler yalnızca burada görünür.");
 if(!ids.length){settingsInfo(d,"Arşivinde henüz gönderi yok.");return}
 const loading=document.createElement("p");loading.className="settingsInfo";loading.textContent="Arşiv yükleniyor…";body.appendChild(loading);
 try{
  const r=await client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)").in("id",ids);
  loading.remove();if(r.error){settingsInfo(d,"Arşiv yüklenemedi: "+r.error.message);return}
  const byId=new Map((r.data||[]).map(p=>[String(p.id),p])),rows=ids.map(id=>byId.get(id)).filter(Boolean);
  if(!rows.length){settingsInfo(d,"Arşivinde gösterilebilecek gönderi bulunamadı. Gönderiler silinmiş veya erişim izni değişmiş olabilir.");return}
  rows.forEach(p=>{const wrap=document.createElement("div");wrap.className="settingsCollectionItem";wrap.innerHTML=postCard(p)+'<button type="button" class="settingsSave" data-unarchive="'+esc(p.id)+'">Arşivden çıkar</button>';body.appendChild(wrap)});
  body.querySelectorAll("[data-unarchive]").forEach(b=>b.onclick=async()=>{b.disabled=true;const id=String(b.dataset.unarchive),previous=userPrefs.archive_ids;userPrefs.archive_ids=previous.filter(x=>String(x)!==id);if(await saveUserPrefs()){b.closest(".settingsCollectionItem")?.remove();toast("Gönderi arşivden çıkarıldı");if(!body.querySelector("[data-unarchive]"))settingsInfo(d,"Arşivin boş.")}else{userPrefs.archive_ids=previous;b.disabled=false}});
  bindPostActions();await hydrateLikeStates();
 }catch(error){loading.remove();settingsInfo(d,"Arşiv açılırken hata oluştu: "+(error?.message||"Bilinmeyen hata"))}
}

async function openAccountCenter(){
 const d=settingsDialog("Hesaplar Merkezi"),body=d.querySelector(".settingsDetailBody");
 body.innerHTML='<section class="accountCenterSection"><h3>Hesap bilgileri</h3><div class="accountCenterValue"><small>Kullanıcı adı</small><b>@'+esc(profile?.username||user?.user_metadata?.username||"kullanıcı")+'</b></div><div class="accountCenterValue"><small>Kayıtlı e-posta</small><b>'+esc(user?.email||"E-posta bulunamadı")+'</b></div><div class="accountCenterValue"><small>Hesap kimliği</small><b class="accountUid">'+esc(user?.id||"")+'</b></div></section><section class="accountCenterSection"><h3>Kişisel bilgiler</h3><label class="accountCenterField"><span>Görünen ad</span><input id="accountDisplayName" maxlength="60" value="'+esc(profile?.display_name||"")+'" placeholder="Adın"></label><button class="settingsSave" id="saveAccountDisplayName">Bilgileri kaydet</button></section><section class="accountCenterSection"><h3>E-posta adresini değiştir</h3><label class="accountCenterField"><span>Yeni e-posta</span><input id="accountNewEmail" type="email" autocomplete="email" placeholder="yeni@ornek.com"></label><button class="settingsSave" id="saveAccountEmail">E-posta değişikliği iste</button><p class="accountCenterHint">Güvenlik için yeni e-posta adresine doğrulama bağlantısı gönderilir. Adres, doğrulama tamamlanınca değişir.</p></section><section class="accountCenterSection"><h3>Şifre ve güvenlik</h3><label class="accountCenterField"><span>Yeni şifre</span><input id="accountNewPassword" type="password" autocomplete="new-password" minlength="8" placeholder="En az 8 karakter"></label><label class="accountCenterField"><span>Yeni şifreyi tekrar yaz</span><input id="accountConfirmPassword" type="password" autocomplete="new-password" minlength="8" placeholder="Şifreyi tekrar gir"></label><button class="settingsSave" id="saveAccountPassword">Şifreyi güncelle</button><button class="settingsSecondary" id="sendAccountReset">E-postama şifre sıfırlama bağlantısı gönder</button><p class="accountCenterHint">Şifre değişikliği Supabase hesabında güvenli oturum üzerinden yapılır.</p></section><section class="accountCenterSection"><h3>Bağlı hesaplar</h3><div id="accountIdentityList"><p class="accountCenterHint">Bağlı hesaplar yükleniyor…</p></div><button class="settingsSecondary" id="linkGoogleAccount">Google hesabı bağla</button><p class="accountCenterHint">Google bağlantısı için Supabase panelinde Google sağlayıcısı ve manuel kimlik bağlama etkin olmalıdır.</p></section><p class="accountCenterStatus" id="accountCenterStatus" role="status"></p>';
 const status=d.querySelector("#accountCenterStatus");
 const say=(message,isError=false)=>{status.textContent=message;status.classList.toggle("isError",!!isError)};
 d.querySelector("#saveAccountDisplayName").onclick=async()=>{
  const display_name=d.querySelector("#accountDisplayName").value.trim();
  const {error}=await client.from("profiles").update({display_name}).eq("id",user.id);
  if(error){say(error.message,true);return}
  if(profile)profile.display_name=display_name;
  say("Görünen adın kaydedildi.");
 };
 d.querySelector("#saveAccountEmail").onclick=async()=>{
  const email=d.querySelector("#accountNewEmail").value.trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){say("Geçerli bir e-posta adresi gir.",true);return}
  if(email.toLowerCase()===(user.email||"").toLowerCase()){say("Bu zaten mevcut e-posta adresin.",true);return}
  const b=d.querySelector("#saveAccountEmail");b.disabled=true;
  try{const {error}=await client.auth.updateUser({email});if(error){say(error.message,true);return}say("Doğrulama bağlantısı gönderildi. Yeni adresini doğruladığında e-posta güncellenecek.");}
  catch(e){say(e.message||"E-posta güncellenemedi.",true)}
  finally{b.disabled=false}
 };
 d.querySelector("#saveAccountPassword").onclick=async()=>{
  const password=d.querySelector("#accountNewPassword").value,confirmPassword=d.querySelector("#accountConfirmPassword").value;
  if(password.length<8){say("Şifre en az 8 karakter olmalı.",true);return}
  if(password!==confirmPassword){say("Şifreler birbiriyle eşleşmiyor.",true);return}
  const b=d.querySelector("#saveAccountPassword");b.disabled=true;
  try{const {error}=await client.auth.updateUser({password});if(error){say(error.message,true);return}d.querySelector("#accountNewPassword").value="";d.querySelector("#accountConfirmPassword").value="";say("Şifren başarıyla güncellendi.");}
  catch(e){say(e.message||"Şifre güncellenemedi.",true)}
  finally{b.disabled=false}
 };
 d.querySelector("#sendAccountReset").onclick=async()=>{
  const email=user?.email;if(!email){say("Hesabında kayıtlı e-posta bulunamadı.",true);return}
  const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin});
  if(error)say(error.message,true);else say("Şifre sıfırlama bağlantısı kayıtlı e-posta adresine gönderildi.");
 };
 const renderIdentities=async()=>{
  const box=d.querySelector("#accountIdentityList");
  const {data,error}=await client.auth.getUserIdentities();
  if(error){box.innerHTML='<p class="accountCenterHint">Bağlı hesaplar alınamadı: '+esc(error.message)+'</p>';return}
  const identities=data?.identities||[];
  box.innerHTML=identities.length?identities.map((identity,index)=>'<div class="accountIdentityRow"><span><b>'+esc(identity.provider||"Giriş sağlayıcısı")+'</b><small>'+esc(identity.identity_data?.email||identity.identity_data?.name||identity.identity_data?.preferred_username||"Bağlı kimlik")+'</small></span><button type="button" data-unlink-identity="'+index+'" '+(identities.length<2?'disabled title="Hesabında en az bir giriş yöntemi kalmalı"':'')+'>Bağlantıyı kaldır</button></div>').join(""):'<p class="accountCenterHint">Bağlı harici hesap bulunamadı. TIKORA e-posta ve şifre ile giriş yapıyor.</p>';
  box.querySelectorAll("[data-unlink-identity]").forEach(button=>button.onclick=async()=>{
   const identity=identities[Number(button.dataset.unlinkIdentity)];
   if(!identity||identities.length<2)return;
   if(!confirm((identity.provider||"Bu")+" hesabının TIKORA bağlantısını kaldırmak istiyor musun? Bu yöntemle giriş yapamazsın."))return;
   button.disabled=true;
   const {error}=await client.auth.unlinkIdentity(identity);
   if(error){say(error.message,true);button.disabled=false;return}
   say("Hesap bağlantısı kaldırıldı.");await renderIdentities();
  });
 };
 await renderIdentities();
 d.querySelector("#linkGoogleAccount").onclick=async()=>{
  const b=d.querySelector("#linkGoogleAccount");b.disabled=true;
  try{
   const {data,error}=await client.auth.linkIdentity({provider:"google",options:{redirectTo:location.origin}});
   if(error){say(error.message,true);return}
   if(data?.url)location.assign(data.url);else say("Google bağlantısı başlatılamadı. Supabase OAuth ayarlarını kontrol et.",true);
  }catch(e){say(e.message||"Google hesabı bağlanamadı. Supabase sağlayıcı ve yönlendirme ayarlarını kontrol et.",true)}
  finally{b.disabled=false}
 };
}
async function openBlockedAccounts(){
 const {data:blocks,error}=await client.from("blocks").select("blocked_id").eq("blocker_id",user.id);
 if(error){safeErr(error);return}
 const ids=(blocks||[]).map(x=>x.blocked_id).filter(Boolean);
 let people=[];
 if(ids.length){const r=await client.from("profiles").select("id,username,avatar_url").in("id",ids);if(r.error){safeErr(r.error);return}people=r.data||[]}
 const d=document.createElement("dialog");d.className="settingsDetailDialog";
 d.innerHTML='<div class="settingsDetailHead"><button type="button" data-close>‹</button><b>Engellenen hesaplar</b></div><div class="settingsDetailBody">'+(people.map(p=>'<div class="accountIdentityRow"><span><b>@'+esc(p.username||"kullanıcı")+'</b></span><button type="button" data-unblock="'+p.id+'">Engeli kaldır</button></div>').join("")||'<p class="settingsInfo">Engellediğin hesap bulunmuyor.</p>')+'</div>';
 document.body.appendChild(d);d.showModal();d.querySelector("[data-close]").onclick=()=>d.close();
 d.querySelectorAll("[data-unblock]").forEach(b=>b.onclick=async()=>{if(!confirm("Bu hesabın engelini kaldırmak istiyor musun?"))return;b.disabled=true;const {error}=await client.from("blocks").delete().eq("blocker_id",user.id).eq("blocked_id",b.dataset.unblock);if(error){safeErr(error);b.disabled=false;return}toast("Engel kaldırıldı");b.closest(".accountIdentityRow").remove();if(!d.querySelector("[data-unblock]"))d.querySelector(".settingsDetailBody").innerHTML='<p class="settingsInfo">Engellenen hesap bulunmuyor.</p>'});
 d.addEventListener("close",()=>d.remove());
}
async function openTikoraAdSection(id){
 const title=id==="adPromotion"?"Reklam ve tanıtım":id==="adCenter"?"TIKORA Reklam Merkezi":id==="advertiserApply"?"Reklam veren başvurusu":id==="adCampaign"?"Kampanya oluşturma":"Reklam bakiyesi ve kampanyalarım";
 const d=settingsDialog(title),body=d.querySelector(".settingsDetailBody");
 const info=message=>settingsInfo(d,message);
 const button=(label,fn,cls="settingsSave")=>{const b=document.createElement("button");b.type="button";b.className=cls;b.textContent=label;b.addEventListener("click",fn);body.appendChild(b);return b};
 const field=(label,placeholder,value="",type="text")=>{const wrap=document.createElement("label");wrap.className="accountCenterField";const titleEl=document.createElement("span");titleEl.textContent=label;const input=document.createElement(type==="textarea"?"textarea":"input");input.className=type==="textarea"?"settingsTextarea":"settingsInput";if(type!=="textarea")input.type=type;input.placeholder=placeholder;input.value=value||"";wrap.append(titleEl,input);body.appendChild(wrap);return input};
 const [accountResult,packageResult]=await Promise.all([
  client.from("advertiser_accounts").select("id,business_name,contact_email,website_url,status,created_at").eq("user_id",user.id).maybeSingle(),
  client.from("ad_credit_packages").select("id,title,credit_amount,price_amount,currency,google_play_product_id").eq("enabled",true).order("display_order",{ascending:true})
 ]);
 if(accountResult.error){info("Reklam hesabı bilgisi yüklenemedi: "+accountResult.error.message);return}
 if(packageResult.error)console.warn("Reklam kredi paketleri alınamadı:",packageResult.error.message);
 const account=accountResult.data;
 const [campaignResult,walletResult]=account?await Promise.all([
  client.from("ad_campaigns").select("id,name,status,daily_budget,total_budget,spent_amount,starts_at,ends_at,created_at").eq("advertiser_id",account.id).order("created_at",{ascending:false}).limit(30),
  client.from("ad_wallet_ledger").select("id,entry_type,amount,currency,status,description,created_at").eq("advertiser_id",account.id).order("created_at",{ascending:false}).limit(40)
 ]):[{data:[],error:null},{data:[],error:null}];
 if(campaignResult.error||walletResult.error){info("Reklam bilgileri yüklenemedi: "+(campaignResult.error||walletResult.error).message);return}
 const campaigns=campaignResult.data||[],ledger=walletResult.data||[];
 const statusLabel={pending:"İncelemede",active:"Onaylandı",rejected:"Reddedildi",suspended:"Askıya alındı",draft:"Taslak",pending_review:"İnceleme bekliyor",approved:"Onaylandı",paused:"Duraklatıldı",completed:"Tamamlandı"};
 if(id==="adCenter"||id==="adPromotion"){
  info("TIKORA reklam hesabını, kampanyalarını ve reklam bakiyeni bu ekrandan yönetebilirsin.");
  const summary=document.createElement("div");summary.className="adCenterSummary";
  [["Reklam veren",account?statusLabel[account.status]||account.status:"Başvuru yok"],["Kampanya sayısı",String(campaigns.length)],["Bekleyen inceleme",String(campaigns.filter(c=>c.status==="pending_review").length)]].forEach(([k,v])=>{const b=document.createElement("b");b.textContent=k;const span=document.createElement("span");span.textContent=v;summary.append(b,span)});
  body.appendChild(summary);
  button(account?"Reklam veren hesabım":"Reklam veren başvurusu",()=>{d.close();openTikoraAdSection("advertiserApply")});
  button("Kampanya oluştur",()=>{d.close();openTikoraAdSection("adCampaign")});
  button("Reklam bakiyesi ve kampanyalarım",()=>{d.close();openTikoraAdSection("adWallet")});
  if(campaigns.length){const heading=document.createElement("h3");heading.textContent="Son kampanyalar";body.appendChild(heading);const list=document.createElement("div");list.className="adCampaignList";campaigns.slice(0,8).forEach(c=>{const row=document.createElement("div");row.className="adCampaignRow";const b=document.createElement("b");b.textContent=c.name;const span=document.createElement("span");span.textContent=(statusLabel[c.status]||c.status)+" · Günlük "+Number(c.daily_budget).toLocaleString("tr-TR")+" TL · Harcama "+Number(c.spent_amount||0).toLocaleString("tr-TR")+" TL";row.append(b,span);list.appendChild(row)});body.appendChild(list)}
  info("Not: Kampanyalar onaylanıp ödeme ve reklam dağıtım kontrolleri tamamlanmadan yayınlanmaz. Bu ekranda ödeme yapılmış gibi gösterilmez.");
  return;
 }
 if(id==="advertiserApply"){
  if(account){info("İşletme: "+account.business_name);info("Başvuru durumu: "+(statusLabel[account.status]||account.status));if(account.status==="pending")info("Başvurun TIKORA ekibinin incelemesini bekliyor.");else if(account.status==="active")info("Reklam veren hesabın etkin. Kampanya taslağı oluşturabilirsin.");else info("Reklam hesabının durumuyla ilgili destek ekibine başvurabilirsin.");button("Reklam merkezine dön",()=>{d.close();openTikoraAdSection("adCenter")},"settingsSecondary");return}
  info("İşletme bilgilerini gönder. Başvurun TIKORA tarafından incelenmek üzere kaydedilir.");
  const business=field("İşletme adı","İşletme veya marka adı");
  const email=field("İletişim e-postası","ornek@isletme.com",user.email||"","email");
  const website=field("İnternet sitesi (isteğe bağlı)","https://...");
  button("Başvuruyu gönder",async()=>{const name=business.value.trim(),mail=email.value.trim(),site=website.value.trim();if(name.length<2||! /^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(mail)){toast("İşletme adını ve geçerli e-posta adresini gir.");return}if(site&&!/^https?:\/\//i.test(site)){toast("İnternet sitesi http:// veya https:// ile başlamalı.");return}const b=body.querySelector("button.settingsSave");if(b)b.disabled=true;try{const {error}=await client.from("advertiser_accounts").insert({user_id:user.id,business_name:name,contact_email:mail,website_url:site||null,status:"pending"});if(error)throw error;toast("Reklam veren başvurun kaydedildi.");d.close();openTikoraAdSection("adCenter")}catch(error){info("Başvuru kaydedilemedi: "+(error.message||"Bilinmeyen hata"));if(b)b.disabled=false}});
  return;
 }
 if(id==="adCampaign"){
  if(!account||account.status!=="active"){info("Kampanya oluşturmak için reklam veren hesabının TIKORA tarafından onaylanıp etkinleştirilmesi gerekiyor.");button("Reklam veren başvurusunu aç",()=>{d.close();openTikoraAdSection("advertiserApply")});return}
  info("Kampanya bilgilerini gir. Kaydedilen kampanya önce taslak olarak oluşturulur ve reklam incelemesine gönderilmeden yayınlanmaz.");
  const name=field("Kampanya adı","Örn. Yaz indirimi");
  const objectiveWrap=document.createElement("label");objectiveWrap.className="accountCenterField";const objectiveTitle=document.createElement("span");objectiveTitle.textContent="Hedef";const objective=document.createElement("select");objective.className="settingsSelect";objective.innerHTML='<option value="awareness">Marka bilinirliği</option><option value="traffic">İnternet sitesi trafiği</option><option value="engagement">Etkileşim</option>';objectiveWrap.append(objectiveTitle,objective);body.appendChild(objectiveWrap);
  const creativeWrap=document.createElement("label");creativeWrap.className="accountCenterField";const creativeTitle=document.createElement("span");creativeTitle.textContent="İçerik türü";const creative=document.createElement("select");creative.className="settingsSelect";creative.innerHTML='<option value="image">Görsel</option><option value="video">Video</option>';creativeWrap.append(creativeTitle,creative);body.appendChild(creativeWrap);
  const media=field("Görsel/video bağlantısı","https://...");
  const destination=field("Yönlendirme bağlantısı","https://...");
  const headline=field("Reklam başlığı","En fazla 80 karakter");
  const description=field("Açıklama","En fazla 500 karakter","","textarea");
  const daily=field("Günlük bütçe (TL) · En az 10","10","10","number");
  const total=field("Toplam bütçe (TL)","100","100","number");
  const start=field("Başlangıç tarihi","",new Date(Date.now()+86400000).toISOString().slice(0,16),"datetime-local");
  const end=field("Bitiş tarihi","",new Date(Date.now()+8*86400000).toISOString().slice(0,16),"datetime-local");
  const placements=document.createElement("fieldset");placements.className="adPlacementChoices";const legend=document.createElement("legend");legend.textContent="Yayın alanları";placements.appendChild(legend);const selected=new Set(["feed"]);[["feed","Ana akış"],["reels","Reels"],["stories","Hikâyeler"]].forEach(([value,label])=>{const l=document.createElement("label");const c=document.createElement("input");c.type="checkbox";c.checked=selected.has(value);c.addEventListener("change",()=>c.checked?selected.add(value):selected.delete(value));l.append(c,document.createTextNode(label));placements.appendChild(l)});body.appendChild(placements);
  button("Kampanya taslağını kaydet",async()=>{
   const dailyBudget=Number(daily.value),totalBudget=Number(total.value),startDate=new Date(start.value),endDate=new Date(end.value);
   if(name.value.trim().length<2||name.value.trim().length>100||headline.value.trim().length<2||headline.value.trim().length>80||description.value.length>500){toast("Kampanya adı, başlık veya açıklama uzunluğunu kontrol et.");return}
   if(!/^https?:\/\//i.test(media.value.trim())||!/^https?:\/\//i.test(destination.value.trim())){toast("Görsel/video ve yönlendirme bağlantıları http:// veya https:// ile başlamalı.");return}
   if(!Number.isFinite(dailyBudget)||!Number.isFinite(totalBudget)||dailyBudget<10||totalBudget<dailyBudget){toast("Günlük bütçe en az 10 TL, toplam bütçe günlük bütçeden az olamaz.");return}
   if(!Number.isFinite(startDate.getTime())||!Number.isFinite(endDate.getTime())||endDate<=startDate||endDate<=new Date()){toast("Başlangıç ve bitiş tarihlerini kontrol et; bitiş gelecekte olmalı.");return}
   if(!selected.size){toast("En az bir yayın alanı seç.");return}
   const save=body.querySelector("button.settingsSave");if(save)save.disabled=true;
   try{const {error}=await client.from("ad_campaigns").insert({advertiser_id:account.id,name:name.value.trim(),objective:objective.value,placement:[...selected],creative_type:creative.value,media_url:media.value.trim(),destination_url:destination.value.trim(),headline:headline.value.trim(),body:description.value.trim(),daily_budget:dailyBudget,total_budget:totalBudget,starts_at:startDate.toISOString(),ends_at:endDate.toISOString(),target:{},status:"draft"});if(error)throw error;toast("Kampanya taslağı kaydedildi.");d.close();openTikoraAdSection("adWallet")}catch(error){info("Kampanya kaydedilemedi: "+(error.message||"Bilinmeyen hata"));if(save)save.disabled=false}
  });
  return;
 }
 if(id==="adWallet"){
  if(!account){info("Reklam bakiyesi için önce reklam veren başvurusu oluşturmalısın.");button("Reklam veren başvurusu",()=>{d.close();openTikoraAdSection("advertiserApply")});return}
  const balance=ledger.filter(x=>x.status==="posted").reduce((sum,x)=>sum+Number(x.amount||0),0);
  const balanceCard=document.createElement("div");balanceCard.className="adCenterSummary";const label=document.createElement("b");label.textContent="Kullanılabilir reklam bakiyesi";const value=document.createElement("strong");value.textContent=balance.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL";balanceCard.append(label,value);body.appendChild(balanceCard);
  info("Kredi paketleri yalnızca etkin Google Play satın alma akışıyla alınabilir. Bu ekranda henüz tahsilat yapılmaz.");
  if(account.status!=="active")info("Reklam kredisi satın almak için reklam veren hesabının önce TIKORA tarafından onaylanması gerekir.");
  (packageResult.data||[]).forEach(p=>{
   const row=document.createElement("div");row.className="adCampaignRow";
   const b=document.createElement("b");b.textContent=p.title;
   const span=document.createElement("span");span.textContent=Number(p.credit_amount).toLocaleString("tr-TR")+" TL kredi · "+Number(p.price_amount).toLocaleString("tr-TR")+" TL";
   row.append(b,span);
   if(account.status==="active"){
    const buy=document.createElement("button");buy.type="button";buy.className="settingsSave";buy.textContent="Google Play ile satın al";
    buy.addEventListener("click",async()=>{
     buy.disabled=true;buy.textContent="Ürün kontrol ediliyor…";
     try{
      const billing=await NativePurchases.isBillingSupported();
      if(!billing.isBillingSupported)throw new Error("Satın alma için Google Play üzerinden yüklenmiş Android uygulaması gerekli.");
      const productResult=await NativePurchases.getProduct({productIdentifier:p.google_play_product_id,productType:PURCHASE_TYPE.INAPP});
      const product=productResult.product||null;
      if(!product)throw new Error("Bu reklam kredisi ürünü Google Play Console'da bulunamadı veya etkin değil: "+p.google_play_product_id);
      buy.textContent="Ödeme bekleniyor…";
      const transaction=await NativePurchases.purchaseProduct({productIdentifier:p.google_play_product_id,productType:PURCHASE_TYPE.INAPP,quantity:1,autoAcknowledgePurchases:false});
      if(!transaction?.purchaseToken)throw new Error("Google Play satın alma belirteci alınamadı; kredi yüklenmedi.");
      buy.textContent="Ödeme doğrulanıyor…";
      const {data,error}=await client.functions.invoke("ad-billing-verify",{body:{package_id:p.id,purchase_token:transaction.purchaseToken}});
      if(error||!data?.success||!data?.credited)throw new Error(data?.message||data?.error||error?.message||"Satın alma doğrulanamadı; reklam kredisi yüklenmedi.");
      toast(Number(data.credited).toLocaleString("tr-TR")+" TL reklam kredisi yüklendi.");
      d.close();openTikoraAdSection("adWallet");
     }catch(error){console.error("TIKORA reklam kredisi satın alma:",error);info(error?.message||"Reklam kredisi satın alınamadı.");buy.disabled=false;buy.textContent="Tekrar dene";}
    });
    row.appendChild(buy);
   }
   body.appendChild(row);
  });
  if(!(packageResult.data||[]).length)info("Reklam kredisi paketleri Google Play ürünleri tanımlanıp etkinleştirildiğinde burada görünecek.");
  const heading=document.createElement("h3");heading.textContent="Cüzdan hareketleri";body.appendChild(heading);
  if(!ledger.length)info("Henüz reklam cüzdanı hareketi bulunmuyor.");
  const list=document.createElement("div");list.className="adCampaignList";ledger.forEach(x=>{const row=document.createElement("div");row.className="adCampaignRow";const b=document.createElement("b");b.textContent=x.description||({purchase_credit:"Kredi yükleme",campaign_spend:"Kampanya harcaması",refund:"İade",admin_adjustment:"Yönetici düzeltmesi",reversal:"Ters kayıt"}[x.entry_type]||x.entry_type);const span=document.createElement("span");span.textContent=Number(x.amount).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL · "+(x.status==="posted"?"İşlendi":x.status)+" · "+new Date(x.created_at).toLocaleDateString("tr-TR");row.append(b,span);list.appendChild(row)});body.appendChild(list);
  return;
 }
}
async function openSettingsItem(id){
 if(id==="coins"){tikoraGiftSystem.openWallet();return}
 if(id==="privacyCenter"){window.open("privacy.html","_blank","noopener");return}
 if(id==="deleteAccount"){
  const confirmation=prompt("Hesabını ve ilişkili verilerini kalıcı olarak silmek için HESABIMI SIL yaz.");
  if(confirmation!=="HESABIMI SIL"){toast("Hesap silme iptal edildi.");return}
  const second=confirm("Bu işlem geri alınamaz. Gönderilerin, profilin ve hesabın silinecek. Devam edilsin mi?");
  if(!second)return;
  try{
   const result=await client.functions.invoke("delete-account",{body:{confirm:true}});
   if(result.error){let message="Hesap silinemedi. Lütfen daha sonra tekrar dene.";try{const detail=await result.error.context?.json();if(detail?.error)message=detail.error}catch{}throw new Error(message)}
   const rows=readDeviceAccounts().filter(x=>x.user_id!==user.id);localStorage.setItem(TIKORA_DEVICE_ACCOUNTS_KEY,JSON.stringify(rows));
   await client.auth.signOut();user=null;profile=null;authView(false);toast("Hesabın ve ilişkili verilerin silindi.");
  }catch(error){console.error("Hesap silme hatası:",error);toast(error?.message||"Hesap silinemedi.")}
  return;
 }
 if(id==="accounts"){await openAccountCenter();return}
 if(id==="saved"){if(window.tikoraPrefsReady)await window.tikoraPrefsReady.catch(()=>{});await showSavedPosts();return}
 if(id==="archive"){if(window.tikoraPrefsReady)await window.tikoraPrefsReady.catch(()=>{});await showArchivedPosts();return}
 if(id==="blocked"){await openBlockedAccounts();return}
 const map={favorites:["favorite_ids","Favoriler"],closeFriends:["close_friend_ids","Yakın Arkadaşlar"],muted:["muted_ids","Sessize alınan hesaplar"],restricted:["restricted_ids","Kısıtlananlar"]};
 if(map[id])return managePeople(map[id][0],map[id][1]);
 const item=SETTINGS_GROUPS.flatMap(g=>g.items).find(x=>x[0]===id);
 const d=settingsDialog(item?item[1]:"Ayarlar"),body=d.querySelector(".settingsDetailBody");
 const addButton=(label,fn,cls="settingsSave")=>{const b=document.createElement("button");b.type="button";b.className=cls;b.textContent=label;b.onclick=fn;body.appendChild(b);return b};
 const addSelect=(key,label,options)=>{const wrap=document.createElement("label");wrap.className="accountCenterField";const title=document.createElement("span");title.textContent=label;const select=document.createElement("select");select.className="settingsSelect";select.innerHTML=options.map(o=>'<option value="'+esc(o[0])+'">'+esc(o[1])+'</option>').join("");select.value=userPrefs[key]||options[0][0];select.onchange=async()=>{userPrefs[key]=select.value;await saveUserPrefs()};wrap.append(title,select);body.appendChild(wrap);return select};
 const addPublicSelect=(key,column,label,options)=>{const wrap=document.createElement("label");wrap.className="accountCenterField";const title=document.createElement("span");title.textContent=label;const select=document.createElement("select");select.className="settingsSelect";select.innerHTML=options.map(o=>'<option value="'+esc(o[0])+'">'+esc(o[1])+'</option>').join("");select.value=profile?.[column]||userPrefs[key]||options[0][0];select.onchange=async()=>{const {error}=await client.from("profiles").update({[column]:select.value}).eq("id",user.id);if(error){safeErr(error);select.value=profile?.[column]||options[0][0];return}if(profile)profile[column]=select.value;userPrefs[key]=select.value;await saveUserPrefs();toast("İzin tercihi kaydedildi")};wrap.append(title,select);body.appendChild(wrap);return select};
 const addText=(key,label,placeholder,multiline=false)=>{const wrap=document.createElement("label");wrap.className="accountCenterField";const title=document.createElement("span");title.textContent=label;const field=document.createElement(multiline?"textarea":"input");field.className="settingsTextarea";field.value=userPrefs[key]||"";field.placeholder=placeholder;wrap.append(title,field);body.appendChild(wrap);addButton("Kaydet",async()=>{userPrefs[key]=field.value.trim();if(await saveUserPrefs())toast("Ayar kaydedildi")});return field};
 const saveColumn=async(patch)=>{const {error}=await client.from("user_settings").upsert({user_id:user.id,...patch,updated_at:new Date().toISOString()},{onConflict:"user_id"});if(error){safeErr(error);return false}return true};
 if(id==="security"){await openTikoraSecuritySettings();return}
 if(id==="appearance"){
  settingsInfo(d,"TIKORA'nın görünümünü açık veya koyu olarak seç. Tercihin hesabına kaydedilir.");
  const row=document.createElement("label");row.className="prefToggle";row.innerHTML='<span>Karanlık tema</span><input type="checkbox">';
  const toggle=row.querySelector("input");toggle.checked=userPrefs.dark_mode===true;
  toggle.onchange=async()=>{const next=toggle.checked;const {error}=await client.from("user_settings").upsert({user_id:user.id,dark_mode:next,updated_at:new Date().toISOString()},{onConflict:"user_id"});if(error){toggle.checked=!next;safeErr(error);return}userPrefs.dark_mode=next;applyUserPrefs();toast(next?"Karanlık tema açıldı":"Açık tema açıldı")};
  body.appendChild(row);return
 }
 if(id==="verification"){
  if(profile?.is_verified){settingsInfo(d,"Bu hesap doğrulanmış. Mavi tik profilinde ve paylaşımlarında görünür.");return}
  const request=await client.from("verification_requests").select("id,status,created_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(request.error){settingsInfo(d,"Doğrulama sistemi yüklenemedi: "+request.error.message);return}
  if(request.data?.status==="pending"){settingsInfo(d,"Doğrulama talebin incelemede. Sonuç hesabına işlendiğinde mavi tik otomatik görünür.");return}
  if(request.data?.status==="approved"){settingsInfo(d,"Talebin onaylanmış. Profil bilgini yenileyip tekrar kontrol et.");return}
  settingsInfo(d,"Doğrulama talebi gönder. TIKORA ekibi hesabını inceleyip karar verir. Mavi tik yalnızca yetkili onayıyla verilir.");
  const field=(label,placeholder,value,type="text")=>{const wrap=document.createElement("label");wrap.className="accountCenterField";const title=document.createElement("span");title.textContent=label;const input=document.createElement(type==="textarea"?"textarea":"input");input.className=type==="textarea"?"settingsTextarea":"settingsInput";input.placeholder=placeholder;input.value=value||"";wrap.append(title,input);body.appendChild(wrap);return input};
  const fullName=field("Ad soyad","Kimlikteki ad soyad",profile?.display_name||"");
  const profileUrl=field("Profil bağlantısı (isteğe bağlı)","https://...",location.origin+"/#profile");
  const reason=field("Doğrulama nedeni","Hesabının neden doğrulanması gerektiğini açıkla", "","textarea");
  addButton("Doğrulama talebi gönder",async()=>{if(!fullName.value.trim()||!reason.value.trim()){toast("Ad soyad ve doğrulama nedenini doldur");return}const {error}=await client.from("verification_requests").insert({user_id:user.id,full_name:fullName.value.trim(),profile_url:profileUrl.value.trim()||null,reason:reason.value.trim()});if(error){safeErr(error);return}toast("Doğrulama talebin gönderildi");d.close()});return
 }
 if(id==="privacy"){
  body.innerHTML='<label class="prefToggle"><span>Gizli hesap</span><input id="detPrivate" type="checkbox"></label><label class="prefToggle"><span>Mesaj almaya izin ver</span><input id="detMessages" type="checkbox"></label><button class="settingsSave" id="savePrivacy">Kaydet</button>';
  $("detPrivate").checked=$("privateAccount").checked;$("detMessages").checked=$("allowMessages").checked;
  $("savePrivacy").onclick=async()=>{$("privateAccount").checked=$("detPrivate").checked;$("allowMessages").checked=$("detMessages").checked;await $("saveSettings").click();d.close()};return
 }
 if(id==="status"){
  settingsInfo(d,"Hesabın etkin. Bu ekranda TIKORA hesabının mevcut durumunu görebilirsin.");
  settingsInfo(d,"Kullanıcı adı: @"+(profile?.username||"kullanıcı"));
  settingsInfo(d,"E-posta doğrulaması: "+(user?.email_confirmed_at?"Doğrulanmış":"Henüz doğrulanmamış"));
  settingsInfo(d,"Hesap gizliliği: "+(profile?.is_private?"Gizli":"Herkese açık"));
  addButton("Hesap güvenliğini aç",()=>{d.close();openSettingsItem("accounts")});return
 }
 if(id==="accountTools"){
  settingsInfo(d,"Hesap türünü seç. Bu tercih TIKORA profilinde kullanılır; profesyonel istatistikler mevcut veriler üzerinden gösterilir.");
  addSelect("account_type","Hesap türü",[["personal","Kişisel"],["creator","İçerik üreticisi"],["business","İşletme"]]);
  const [p,l,c]=await Promise.all([client.from("posts").select("id",{count:"exact",head:true}).eq("user_id",user.id),client.from("likes").select("id",{count:"exact",head:true}).eq("user_id",user.id),client.from("comments").select("id",{count:"exact",head:true}).eq("user_id",user.id)]);
  settingsInfo(d,"Gönderi sayısı: "+(p.count||0));settingsInfo(d,"Yaptığın beğeni: "+(l.count||0));settingsInfo(d,"Yorum sayısı: "+(c.count||0));return
 }
 if(id==="notifications"){
  settingsToggle(d,"quiet_notifications","Uygulama içi bildirim seslerini/sunumunu sessize al");
  settingsToggle(d,"notifications_enabled","Bildirim rozetlerini ve uygulama içi uyarıları göster");
  settingsToggle(d,"live_notifications_enabled","Takip ettiğim hesaplar canlı yayın açtığında bildirim al");
  addButton("Bildirim kutusunu aç",()=>{d.close();showScreen("notifications")});
  addButton("Cihaz bildirim iznini yönet",async()=>{if(!("Notification"in window)){toast("Bu cihazda web bildirim izni kullanılamıyor");return}const p=await Notification.requestPermission();toast("Cihaz bildirim izni: "+p)},"settingsSecondary");return
 }
 if(id==="messages"){
  settingsInfo(d,"Bu tercih, TIKORA hesabında mesaj almayı açıp kapatır.");
  const wrap=document.createElement("label");wrap.className="prefToggle";wrap.innerHTML='<span>Mesaj almaya izin ver</span><input type="checkbox">';const check=wrap.querySelector("input");check.checked=$("allowMessages").checked;check.onchange=async()=>{const {error}=await client.from("profiles").update({allow_messages:check.checked}).eq("id",user.id);if(error){safeErr(error);check.checked=!check.checked;return}const ok=await saveColumn({allow_messages:check.checked});if(ok){$("allowMessages").checked=check.checked;userPrefs.allow_messages=check.checked;if(profile)profile.allow_messages=check.checked;await saveUserPrefs();toast(check.checked?"Mesaj alma açıldı":"Mesaj alma kapatıldı") }else check.checked=!check.checked};body.appendChild(wrap);
  settingsToggle(d,"story_replies","Hikâye yanıtlarına izin ver");return
 }
 if(id==="story"){
  const row=document.createElement("label");row.className="prefToggle";row.innerHTML='<span>Hikâyelere mesajla yanıt verilmesine izin ver</span><input type="checkbox">';
  const replyCheck=row.querySelector("input");replyCheck.checked=profile?.allow_story_replies!==false;
  replyCheck.onchange=async()=>{const {error}=await client.from("profiles").update({allow_story_replies:replyCheck.checked}).eq("id",user.id);if(error){safeErr(error);replyCheck.checked=!replyCheck.checked;return}if(profile)profile.allow_story_replies=replyCheck.checked;userPrefs.story_replies=replyCheck.checked;await saveUserPrefs();toast("Hikâye yanıt izni kaydedildi")};
  body.appendChild(row);settingsInfo(d,"Hikâyeler 24 saat sonra otomatik olarak sona erer. Canlı yayın ve konum paylaşımı TIKORA'da henüz etkin değildir.");return
 }
 if(id==="tags"){
  settingsInfo(d,"Etiketleme ve bahsetme izinleri, TIKORA'da bu özellikler etkinleştirildiğinde uygulanacak hesap tercihleridir.");
  addPublicSelect("allow_tags","allow_tags","Sana kimler etiket ekleyebilir",[["everyone","Herkes"],["following","Takip ettiklerin"],["nobody","Hiç kimse"]]);
  addPublicSelect("allow_mentions","allow_mentions","Senden kimler bahsedebilir",[["everyone","Herkes"],["following","Takip ettiklerin"],["nobody","Hiç kimse"]]);return
 }
 if(id==="comments"){
  settingsToggle(d,"comment_filter","Gizli sözcük filtresini yorumlarda uygula");
  addText("hidden_words","Gizlemek istediğin sözcükler","Virgülle ayırarak yaz",true);
  settingsInfo(d,"Filtre açıkken yazdığın sözcükleri içeren yorumlar senin yorum görünümünde gizlenir.");return
 }
 if(id==="sharing"){
  settingsToggle(d,"allow_external_share","Gönderilerimi cihazımdaki diğer uygulamalarla paylaşmaya izin ver");
  settingsInfo(d,"Bu ayar kapalıyken TIKORA gönderilerinin paylaşım bağlantısı dışarı açılmaz.");return
 }
 if(id==="limits"){
  settingsInfo(d,"Günlük kullanım süresi sınırı Zaman yönetimi bölümünden ayarlanır.");
  const n=document.createElement("input");n.type="number";n.min="0";n.max="100";n.value=userPrefs.daily_post_limit||0;n.className="settingsNumber";body.appendChild(n);
  settingsInfo(d,"Günlük gönderi sınırı. 0 değeri sınır olmadığı anlamına gelir.");
  addButton("Gönderi sınırını kaydet",async()=>{userPrefs.daily_post_limit=Math.max(0,Math.min(100,Number(n.value)||0));if(await saveUserPrefs())toast("Günlük gönderi sınırı kaydedildi")});return
 }
 if(id==="hiddenWords"){
  addText("hidden_words","Gizli sözcükler","Virgülle ayırarak yaz",true);
  settingsInfo(d,"Bu sözcükleri içeren yorumlar filtre açıkken yorum listende gösterilmez.");return
 }
 if(id==="content"){
  settingsToggle(d,"following_only","Yalnızca takip ettiğim hesapların gönderilerini göster");
  settingsToggle(d,"hide_suggested_posts","Takip etmediğim hesapların önerilen gönderilerini gizle");
  settingsInfo(d,"Bu tercihler ana sayfa akışını etkiler.");return
 }
 if(id==="likes"){settingsToggle(d,"hide_like_counts","Beğeni ve paylaşım sayılarını gizle");return}
 if(id==="accessibility"){
  settingsToggle(d,"large_text","Büyük yazı");settingsToggle(d,"high_contrast","Yüksek kontrast");settingsToggle(d,"reduce_motion","Hareketleri azalt");return
 }
 if(id==="data"){
  settingsToggle(d,"data_saver","Veri tasarrufu (videoları daha az ön yükle)");
  settingsInfo(d,"Veri tasarrufu açıkken videolar otomatik ön yüklenmez. Fotoğraflar dokunulduğunda yüklenir.");return
 }
 if(id==="time"){
  const key="tikora_usage_"+user.id+"_"+new Date().toISOString().slice(0,10);
  settingsInfo(d,"Bugünkü TIKORA kullanımın: "+Math.floor((Number(localStorage.getItem(key))||0)/60)+" dakika.");
  const n=document.createElement("input");n.type="number";n.min="0";n.max="1440";n.value=userPrefs.daily_limit_minutes||0;n.className="settingsNumber";body.appendChild(n);
  addButton("Günlük sınırı kaydet",async()=>{userPrefs.daily_limit_minutes=Math.max(0,Math.min(1440,Number(n.value)||0));if(await saveUserPrefs())toast("Günlük sınır kaydedildi")});return
 }
 if(id==="permissions"){
  settingsInfo(d,"İzinler, ilgili özelliği kullandığında cihazından istenir.");
  addButton("Bildirim iznini iste",async()=>{if(!("Notification"in window))return toast("Bildirim izni bu cihazda desteklenmiyor");toast("Bildirim izni: "+await Notification.requestPermission())});
  addButton("Kamera iznini kontrol et",async()=>{try{const stream=await navigator.mediaDevices.getUserMedia({video:true});stream.getTracks().forEach(t=>t.stop());toast("Kamera izni verildi")}catch(e){toast("Kamera izni verilmedi veya kamera kullanılamıyor")}},"settingsSecondary");
  addButton("Mikrofon iznini kontrol et",async()=>{try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});stream.getTracks().forEach(t=>t.stop());toast("Mikrofon izni verildi")}catch(e){toast("Mikrofon izni verilmedi veya mikrofon kullanılamıyor")}},"settingsSecondary");return
 }
 if(id==="sitePermissions"){
  settingsInfo(d,"Tarayıcı/Android tarafından verilen site izinlerinin durumu:");
  if(!navigator.permissions?.query){settingsInfo(d,"Bu cihaz izin durumlarını sorgulamayı desteklemiyor.");return}
  for(const name of ["camera","microphone","geolocation","notifications"]){try{const p=await navigator.permissions.query({name});settingsInfo(d,name+": "+p.state)}catch(e){settingsInfo(d,name+": Bu cihazda sorgulanamıyor")}}return
 }
 if(id==="language"){
  settingsInfo(d,"Bu sürümde desteklenen arayüz dili Türkçedir.");
  settingsInfo(d,"Uygulama dili: Türkçe");
  settingsInfo(d,"Diğer diller için tüm ekranların çeviri dosyaları henüz hazır değil. Eksik veya yarım çeviri sunmamak için şu anda dil değiştirme seçeneği gösterilmiyor.");return
 }
 if(id==="family"){
  settingsInfo(d,"Aile ve güvenlik araçları: hesabını gizli yapabilir, mesaj almayı kapatabilir ve istenmeyen hesapları engelleyebilirsin.");
  addButton("Hesap gizliliğini düzenle",()=>{d.close();openSettingsItem("privacy")});
  addButton("Engellenen hesapları yönet",()=>{d.close();openBlockedAccounts()},"settingsSecondary");return
 }
 if(id==="subscriptions"){
  const end=profile?.premium_trial_ends_at?new Date(profile.premium_trial_ends_at):null;
  if(profile?.founder_slot&&end&&end.getTime()>Date.now())settingsInfo(d,"İlk 100 kampanyası: 2 ay ücretsiz Premium aktif. Bitiş tarihi: "+end.toLocaleDateString("tr-TR")+". Mavi tik hesabına kalıcı olarak tanımlandı.");
  else if(profile?.founder_slot)settingsInfo(d,"İlk 100 üye ayrıcalığın: Mavi tik kalıcı. Ücretsiz Premium deneme süren sona erdi.");
  else settingsInfo(d,"Mevcut hesap planın: Ücretsiz TIKORA hesabı.");
  settingsInfo(d,"Premium ödeme sistemi şu anda kapalıdır. Google Play ödeme ve sunucu doğrulaması hazır olana kadar ücret alınmaz.");return
 }
 if(id==="orders"){
  settingsInfo(d,"TIKORA'da şu anda sipariş veya uygulama içi satın alma özelliği bulunmuyor.");
  settingsInfo(d,"Satın alma sistemi etkin olmadığından gösterilecek bir sipariş geçmişi yok.");return
 }
 if(id==="activity"){
  const loading=document.createElement("p");loading.className="settingsInfo";loading.textContent="Hareketlerin yükleniyor…";body.appendChild(loading);
  try{
   const results=await Promise.all([
    client.from("posts").select("id",{count:"exact",head:true}).eq("user_id",user.id),
    client.from("likes").select("id",{count:"exact",head:true}).eq("user_id",user.id),
    client.from("comments").select("id",{count:"exact",head:true}).eq("user_id",user.id)
   ]);
   loading.remove();
   const failed=results.find(x=>x.error);
   if(failed){settingsInfo(d,"Hareketlerin alınamadı: "+(failed.error.message||"Veri yükleme hatası"));return}
   settingsInfo(d,"Gönderilerin: "+(results[0].count||0));
   settingsInfo(d,"Beğendiğin gönderiler: "+(results[1].count||0));
   settingsInfo(d,"Yaptığın yorumlar: "+(results[2].count||0));
  }catch(error){
   loading.remove();
   settingsInfo(d,"Hareketlerin yüklenirken hata oluştu: "+(error?.message||"Bilinmeyen hata"));
  }
  return
 }
 if(id==="friendsActivity"){
  settingsInfo(d,"Takip ettiğin hesapların en yeni gönderileri burada gösterilir.");
  const follows=await client.from("follows").select("following_id").eq("follower_id",user.id);
  if(follows.error){settingsInfo(d,"Takip listesi yüklenemedi: "+follows.error.message);return}
  const ids=(follows.data||[]).map(x=>x.following_id).filter(Boolean);
  if(!ids.length){settingsInfo(d,"Henüz takip ettiğin hesap yok.");return}
  const result=await client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)").in("user_id",ids).order("created_at",{ascending:false}).limit(30);
  if(result.error){settingsInfo(d,"Arkadaş gönderileri yüklenemedi: "+result.error.message);return}
  const rows=(result.data||[]).filter(p=>!userPrefs.muted_ids.includes(String(p.user_id)));
  if(!rows.length){settingsInfo(d,"Takip ettiğin hesaplardan henüz gösterilecek gönderi yok.");return}
  const list=document.createElement("div");list.className="settingsActivityFeed";list.innerHTML=rows.map(postCard).join("");
  body.appendChild(list);bindPostActions();await hydrateLikeStates();return
 }
 if(id==="crossShare"){
  settingsInfo(d,"Dış uygulamalarla paylaşım izni, Paylaşım bölümündeki tek ayardan yönetilir. Buradaki ayar aynı tercihi ikinci kez oluşturmadan ilgili bölüme götürür.");
  addButton("Paylaşım ayarlarını aç",()=>{d.close();openSettingsItem("sharing")});return
 }
 if(id==="invite"){
  settingsInfo(d,"TIKORA'yı arkadaşlarınla paylaş. Bağlantı, TIKORA yüklü Android telefonlarda uygulamayı açar.");
  const linkCard=document.createElement("div");linkCard.className="inviteLinkCard";
  const linkLabel=document.createElement("b");linkLabel.textContent="TIKORA uygulama bağlantısı";
  const link=document.createElement("span");link.className="invitePublicLink";link.textContent=TIKORA_PUBLIC_URL;
  linkCard.append(linkLabel,link);body.appendChild(linkCard);
  addButton("TIKORA bağlantısını paylaş",()=>shareTikoraInviteLink().catch(error=>toast("Paylaşım açılamadı: "+(error?.message||"Tekrar dene"))));
  addButton("Bağlantıyı kopyala",()=>copyTikoraInviteLink().catch(error=>toast("Kopyalama başarısız: "+(error?.message||"Tekrar dene"))),"settingsSecondary");return
 }
 if(id==="downloads"||id==="privacyCenter"){
  settingsInfo(d,"TIKORA hesabındaki verilerinin JSON yedeğini cihazına indirebilirsin. Bu işlem sunucudaki verileri silmez.");
  addButton("Verilerimi indir",async()=>{
   const [pr,po,co,li,sa,st,bl,fo,ur]=await Promise.all([
    client.from("profiles").select("*").eq("id",user.id).maybeSingle(),
    client.from("posts").select("*").eq("user_id",user.id),
    client.from("comments").select("*").eq("user_id",user.id),
    client.from("likes").select("*").eq("user_id",user.id),
    client.from("saved_posts").select("*").eq("user_id",user.id),
    client.from("stories").select("*").eq("user_id",user.id),
    client.from("blocks").select("blocked_id").eq("blocker_id",user.id),
    client.from("follows").select("following_id").eq("follower_id",user.id),
    client.from("user_settings").select("preferences,notifications_enabled,private_account,allow_messages,language").eq("user_id",user.id).maybeSingle()
   ]);
   const failed=[pr,po,co,li,sa,st,bl,fo,ur].find(x=>x.error);if(failed){safeErr(failed.error);return}
   const blob=new Blob([JSON.stringify({exported_at:new Date().toISOString(),profile:pr.data,posts:po.data,comments:co.data,likes:li.data,saved_posts:sa.data,stories:st.data,blocked_accounts:bl.data,following:fo.data,settings:ur.data},null,2)],{type:"application/json"});
   const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="tikora-verilerim.json";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);toast("Veri yedeğin indirildi");
  });return
 }
 if(id==="help"||id==="metaAi"){
  settingsInfo(d,id==="metaAi"?"TIKORA içinde Meta AI hizmeti bulunmuyor. TIKORA destek ekibine sorun veya öneri gönderebilirsin.":"Sorununu veya önerini TIKORA destek ekibine ilet.");
  const t=document.createElement("textarea");t.className="settingsTextarea";t.placeholder="Sorununu veya önerini yaz";body.appendChild(t);
  addButton("Destek talebi gönder",async()=>{if(!t.value.trim())return toast("Mesajını yaz");const r=await client.from("reports").insert({reporter_id:user.id,reason:"Destek talebi",details:t.value.trim()});if(r.error)safeErr(r.error);else{toast("Destek talebin alındı");d.close()}});
  return
 }
 if(id==="about"){settingsInfo(d,"TIKORA sosyal paylaşım uygulaması.");settingsInfo(d,"Sürüm: 1.0.0");settingsInfo(d,"Hesap: @"+(profile?.username||"kullanıcı"));return}
 settingsInfo(d,"Bu ayar için TIKORA'da henüz bağlı bir özellik bulunmuyor. Kullanılmayan harici servisleri çalışıyormuş gibi göstermiyoruz.");
}
async function openNotificationPost(postId,showCommentsAfter=false){
 if(!postId){toast("Bu bildirime ait gönderi bağlantısı bulunamadı.");return}
 const {data,error}=await client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)").eq("id",postId).maybeSingle();
 if(error||!data){toast("Bu gönderi artık bulunamıyor.");if(error)safeErr(error);return}
 const d=document.createElement("dialog");d.className="notificationPostDialog";
 d.innerHTML='<div class="notificationPostHead"><b>Bildirim içeriği</b><button type="button" aria-label="Kapat">×</button></div><div class="notificationPostBody">'+postCard(data)+'</div>';
 document.body.appendChild(d);d.showModal();d.querySelector(".notificationPostHead button").onclick=()=>d.close();
 d.addEventListener("click",event=>{if(event.target===d)d.close()});
 d.addEventListener("close",()=>d.remove());
 bindPostActions();
 if(showCommentsAfter)await showComments(postId);
}
async function loadNotifications(){
 const box=$("notificationList");if(!box||!user?.id)return;
 box.innerHTML='<p class="empty">Bildirimler yükleniyor…</p>';
 const currentUserId=user.id;
 const {data,error}=await client.from("notifications").select("id,type,actor_id,reference_id,is_read,created_at").eq("user_id",currentUserId).order("created_at",{ascending:false}).limit(60);
 if(error){box.innerHTML='<p class="empty">Bildirimler yüklenemedi: '+esc(error.message)+'</p>';return}
 // Collapse repeated like events from the same account on the same post.
 // Keep the newest row so the existing tap/delete actions still use a real notification ID.
 const seenLikes=new Set();
 const rows=(data||[]).filter(n=>{
  if(String(n.type||"").toLowerCase()!=="like")return true;
  const key=[n.actor_id||"",n.reference_id||""].join(":");
  if(seenLikes.has(key))return false;
  seenLikes.add(key);return true;
 });
 const ids=[...new Set(rows.map(x=>x.actor_id).filter(Boolean))];
 // Fetch all actor profiles in one request instead of one request per notification.
 const peopleResult=ids.length?await client.from("profiles").select("id,username,is_verified").in("id",ids):{data:[],error:null};
 if(peopleResult.error)console.warn("Bildirim gönderenleri alınamadı:",peopleResult.error.message);
 const names=Object.fromEntries((peopleResult.data||[]).map(p=>[String(p.id),p]));
 // Render as soon as the notification data and one batched profile query are ready.
 // Read-status writes run in the background and cannot delay the page.
 const markRead=client.from("notifications").update({is_read:true}).eq("user_id",currentUserId).eq("is_read",false)
  .then(result=>{if(result.error)console.warn("Bildirimler okundu olarak işaretlenemedi:",result.error.message);else refreshNotificationCount();})
  .catch(err=>console.warn("Bildirim okundu durumu güncellenemedi:",err));
 rows.forEach(row=>{if(row.is_read===false||row.is_read==null)row.is_read=true;});

 const labels={message:"sana mesaj gönderdi",like:"gönderini beğendi",comment:"gönderine yorum yaptı",follow:"seni takip etmeye başladı",follow_request:"seni takip etmek istiyor",follow_accepted:"takip isteğini kabul etti",friend_request:"sana arkadaşlık isteği gönderdi",live:"canlı yayın başlattı",message_request:"sana mesaj isteği gönderdi"};
 box.innerHTML=rows.map(n=>{
  const actor=names[String(n.actor_id)],label=labels[n.type]||"yeni bir etkinlik yaptı";
  const isFollowRequest=n.type==="follow_request"&&!!n.reference_id;
  const requestActions=isFollowRequest?'<div class="notificationRequestActions"><button type="button" data-follow-request-action="accept" data-request-id="'+esc(n.reference_id)+'" data-notification-id="'+esc(n.id)+'">Kabul et</button><button type="button" class="secondary" data-follow-request-action="reject" data-request-id="'+esc(n.reference_id)+'" data-notification-id="'+esc(n.id)+'">Reddet</button></div>':'';
  return '<div class="notificationRow" data-notice-row="'+esc(n.id)+'" style="display:flex;align-items:stretch;gap:8px"><div class="notificationMain" style="flex:1;min-width:0"><button type="button" class="card notificationItem" data-notice="'+esc(n.id)+'" data-actor="'+esc(n.actor_id||"")+'" data-type="'+esc(n.type||"")+'" data-reference="'+esc(n.reference_id||"")+'" style="width:100%;min-width:0;cursor:pointer;text-align:left;touch-action:manipulation;font-size:15px;line-height:1.5"><b class="notificationActor">@'+esc(actor?.username||"Kullanıcı")+' '+verifiedBadge(actor?.is_verified)+founderBadge(n.actor_id)+'</b> <span class="notificationText">'+label+'</span> <small class="notificationDate">'+new Date(n.created_at).toLocaleString("tr-TR")+'</small> '+(n.is_read?"":"• Yeni")+'</button>'+requestActions+'</div><button type="button" class="notificationDelete" data-delete-notice="'+esc(n.id)+'" aria-label="Bildirimi sil" title="Bildirimi sil" hidden style="align-self:center;flex:0 0 44px;width:44px;height:44px;border:0;border-radius:10px;background:#d92d3a;color:#fff;font-size:20px">🗑</button></div>'
 }).join("")||'<p class="empty">Henüz bildirimin yok.</p>';
 box.querySelectorAll("[data-notice]").forEach(b=>{
  let holdTimer=null;
  const cancelHold=()=>{if(holdTimer!==null){clearTimeout(holdTimer);holdTimer=null}};
  b.addEventListener("pointerdown",event=>{if(event.button!==undefined&&event.button!==0)return;cancelHold();holdTimer=setTimeout(()=>{const removeButton=b.closest(".notificationRow")?.querySelector("[data-delete-notice]");if(removeButton){removeButton.hidden=false;b.dataset.longPressed="1";if(navigator.vibrate)navigator.vibrate(25)}holdTimer=null},650)});
  ["pointerup","pointerleave","pointercancel"].forEach(type=>b.addEventListener(type,cancelHold));
  b.addEventListener("contextmenu",event=>event.preventDefault());
  b.addEventListener("click",async event=>{
   event.preventDefault();event.stopPropagation();
   if(b.dataset.longPressed==="1"){delete b.dataset.longPressed;return}
   const actorId=b.dataset.actor,type=b.dataset.type,reference=b.dataset.reference;
   b.disabled=true;
   try{
    // Navigation must never be blocked by a failed read-status update (e.g. RLS/network).
    const noticeType=String(type||"").toLowerCase();
    client.from("notifications").update({is_read:true}).eq("id",b.dataset.notice).eq("user_id",user.id)
     .then(updated=>{if(updated.error)console.warn("Bildirim okundu olarak işaretlenemedi:",updated.error.message);else b.classList.add("read");})
     .catch(error=>console.warn("Bildirim okundu durumu güncellenemedi:",error));
    refreshNotificationCount();
    if(["message","new_message","chat_message"].includes(noticeType)){
     const peerId=actorId||reference;
     if(peerId){await openChat(peerId);return}
     toast("Mesajı gönderen kullanıcı bulunamadı.");return
    }
    if(["message_request","dm_request","chat_request"].includes(noticeType)){
     await showMessageRequests();return
    }
    if(["live","live_started","live_stream"].includes(noticeType)){
     let liveId=reference;
     if(!liveId&&actorId){
      const liveLookup=await client.from("live_streams").select("id").eq("user_id",actorId).eq("status","live").order("started_at",{ascending:false}).limit(1).maybeSingle();
      if(liveLookup.error)throw liveLookup.error;
      liveId=liveLookup.data?.id||"";
     }
     if(!liveId){toast("Bu kullanıcının şu anda katılabileceğin aktif yayını yok.");return}
     openLiveScreen();
     await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
     await joinTikoraLive(liveId);return
    }
    if(["like","comment","post","mention","reply","tag"].includes(noticeType)){
     if(reference){await openNotificationPost(reference,["comment","reply"].includes(noticeType));return}
     if(actorId){await openUser(actorId);return}
     toast("Bu bildirimin gönderisi artık bulunamıyor.");return
    }
    if(["follow","friend_request","follow_request","friend_accepted"].includes(noticeType)){
     if(actorId){await openUser(actorId);return}
     toast("Bu bildirimi gönderen profil bulunamadı.");return
    }
    if(actorId){await openUser(actorId);return}
    toast("Bu bildirimin açılacağı içerik bulunamadı.");
   }catch(e){safeErr(e)}finally{b.disabled=false}
  });
 });
 box.querySelectorAll("[data-follow-request-action]").forEach(button=>button.addEventListener("click",async event=>{
  event.preventDefault();event.stopPropagation();
  if(button.disabled)return;
  button.disabled=true;
  const row=button.closest(".notificationRow");
  const accept=button.dataset.followRequestAction==="accept";
  try{
   const result=await client.rpc("respond_to_follow_request",{p_request_id:button.dataset.requestId,p_accept:accept});
   if(result.error)throw result.error;
   const deleted=await client.from("notifications").delete().eq("id",button.dataset.notificationId).eq("user_id",user.id);
   if(deleted.error)console.warn("İşlenen takip isteği bildirimi silinemedi:",deleted.error.message);
   row?.remove();
   toast(accept?"Takip isteği kabul edildi. Profilini artık görebilir.":"Takip isteği reddedildi.");
   refreshNotificationCount();
  }catch(error){button.disabled=false;safeErr(error)}
 }));
 box.querySelectorAll("[data-delete-notice]").forEach(button=>button.addEventListener("click",async event=>{
  event.preventDefault();event.stopPropagation();button.disabled=true;button.textContent="…";
  const {data,error}=await client.from("notifications").delete().eq("id",button.dataset.deleteNotice).eq("user_id",user.id).select("id");
  if(error){button.disabled=false;button.textContent="🗑";safeErr(error);return}
  if(!data||data.length===0){button.disabled=false;button.textContent="🗑";toast("Bildirim silinemedi.");return}
  button.closest(".notificationRow")?.remove();if(!box.querySelector("[data-notice]"))box.innerHTML='<p class="empty">Henüz bildirimin yok.</p>';refreshNotificationCount();
 }));
}
async function refreshNotificationCount(){
 if(!user?.id)return;
 const unreadFilter="is_read.eq.false,is_read.is.null";
 const [noticeR,likeRowsR]=await Promise.all([
  client.from("notifications").select("id",{count:"exact",head:true}).eq("user_id",user.id).or(unreadFilter),
  client.from("notifications").select("actor_id,reference_id").eq("user_id",user.id).eq("type","like").or(unreadFilter).limit(1000)
 ]);
 if(noticeR.error)console.warn("Bildirim sayısı alınamadı:",noticeR.error.message);
 if(likeRowsR.error)console.warn("Beğeni bildirimleri tekilleştirilemedi:",likeRowsR.error.message);
 const likeRows=likeRowsR.data||[];
 const uniqueLikes=new Set(likeRows.map(row=>[row.actor_id||"",row.reference_id||""].join(":")));
 const duplicateLikes=Math.max(0,likeRows.length-uniqueLikes.size);
 const count=Math.max(0,(noticeR.count||0)-duplicateLikes);
 if($("notificationCount"))$("notificationCount").textContent=userPrefs.notifications_enabled===false?"":(count?String(count):"");
}
function startNotificationRealtime(){
 if(window.tikoraNotificationChannel){client.removeChannel(window.tikoraNotificationChannel);window.tikoraNotificationChannel=null}
 window.tikoraNotificationChannel=client.channel("notifications-"+user.id).on("postgres_changes",{event:"INSERT",schema:"public",table:"notifications",filter:`user_id=eq.${user.id}`},payload=>{refreshNotificationCount();const n=payload.new;if(n.actor_id!==user.id&&!userPrefs.quiet_notifications&&userPrefs.notifications_enabled!==false)toast(n.type==="message"?"Yeni mesajın var":n.type==="like"?"Gönderin beğenildi":n.type==="follow_request"?"Yeni takip isteğin var":"Yeni bildirimin var")}).on("postgres_changes",{event:"INSERT",schema:"public",table:"friend_requests",filter:`receiver_id=eq.${user.id}`},()=>{refreshNotificationCount();toast("Yeni arkadaşlık isteğin var")}).subscribe();
}

async function showSavedPosts(){
 const d=settingsDialog("Kaydedilenler"),body=d.querySelector(".settingsDetailBody");
 settingsInfo(d,"Kaydettiğin gönderiler burada listelenir.");
 const loading=document.createElement("p");loading.className="settingsInfo";loading.textContent="Kaydedilen gönderiler yükleniyor…";body.appendChild(loading);
 try{
  const saved=await client.from("saved_posts").select("post_id,created_at").eq("user_id",user.id).order("created_at",{ascending:false});
  loading.remove();if(saved.error){settingsInfo(d,"Kaydedilenler yüklenemedi: "+saved.error.message);return}
  const ids=[...new Set((saved.data||[]).map(x=>String(x.post_id)).filter(Boolean))];
  if(!ids.length){settingsInfo(d,"Henüz kaydettiğin gönderi yok.");return}
  const result=await client.from("posts").select("id,user_id,caption,media_url,media_type,created_at,profiles(username,avatar_url,is_verified)").in("id",ids);
  if(result.error){settingsInfo(d,"Gönderiler alınamadı: "+result.error.message);return}
  const byId=new Map((result.data||[]).map(p=>[String(p.id),p])),rows=ids.map(id=>byId.get(id)).filter(Boolean);
  if(!rows.length){settingsInfo(d,"Kaydedilen gönderiler artık erişilebilir değil veya silinmiş.");return}
  rows.forEach(p=>{const wrap=document.createElement("div");wrap.className="settingsCollectionItem";wrap.innerHTML=postCard(p);body.appendChild(wrap)});
  bindPostActions();await hydrateLikeStates();
 }catch(error){loading.remove();settingsInfo(d,"Kaydedilenler açılırken hata oluştu: "+(error?.message||"Bilinmeyen hata"))}
}
async function showFriendRequests(){
 const {data,error}=await client.from("friend_requests").select("id,sender_id,status,created_at").eq("receiver_id",user.id).eq("status","pending").order("created_at",{ascending:false});
 if(error){safeErr(error);return}
 const ids=(data||[]).map(x=>x.sender_id);let people=[];
 if(ids.length){const r=await client.from("profiles").select("id,username").in("id",ids);people=r.data||[]}
 const names=Object.fromEntries(people.map(p=>[p.id,p.username]));
 const d=document.createElement("dialog");
 d.innerHTML='<h2>Arkadaşlık istekleri</h2>'+((data||[]).map(x=>`<p>@${esc(names[x.sender_id]||"kullanıcı")} <button data-accept="${x.id}">Kabul et</button> <button data-reject="${x.id}">Reddet</button></p>`).join("")||'<p>Bekleyen istek yok.</p>')+'<button id="closeReq">Kapat</button>';
 document.body.appendChild(d);d.showModal();d.querySelector("#closeReq").onclick=()=>d.close();
 d.querySelectorAll("[data-accept]").forEach(b=>b.onclick=async()=>{const r=await client.from("friend_requests").update({status:"accepted"}).eq("id",b.dataset.accept).eq("receiver_id",user.id);if(r.error)safeErr(r.error);else{toast("İstek kabul edildi");b.parentElement.remove();refreshNotificationCount()}});
 d.querySelectorAll("[data-reject]").forEach(b=>b.onclick=async()=>{const r=await client.from("friend_requests").update({status:"rejected"}).eq("id",b.dataset.reject).eq("receiver_id",user.id);if(r.error)safeErr(r.error);else{b.parentElement.remove();refreshNotificationCount()}});
 d.addEventListener("close",()=>d.remove());
}
function startChatRealtime(peer){
 if(window.tikoraChatChannel){client.removeChannel(window.tikoraChatChannel);window.tikoraChatChannel=null}
 const appendIncoming=message=>{if(activePeer!==peer||!$("chatHistory")||message.sender_id===user.id)return;const row=document.createElement("p");row.className="bubble theirs";row.textContent=message.body||"";$("chatHistory").appendChild(row)};
 window.tikoraChatChannel=client.channel("chat-"+[user.id,peer].sort().join("-"))
 .on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:`receiver_id=eq.${user.id}`},payload=>{if(payload.new.sender_id===peer)appendIncoming(payload.new)})
 .on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:`sender_id=eq.${user.id}`},payload=>{if(payload.new.receiver_id===peer)appendIncoming(payload.new)})
 .subscribe();
}


/* TIKORA Live: Jitsi Meet room integration */
let tikoraLiveRoom=null, tikoraLiveApi=null, tikoraLiveRecord=null;
let tikoraGuestPollTimer=null,tikoraGuestPollBusy=false,tikoraLiveGuestMode=false;
const tikoraGiftSystem=initTikoraGiftSystem({client,getUser:()=>user,getLiveRecord:()=>tikoraLiveRecord,getProfile:()=>profile,toast,sendLiveMessage:message=>{if(tikoraLiveApi&&window.tikoraLiveJoined)tikoraLiveApi.executeCommand("sendChatMessage",message,"",true)}});
function stopTikoraGuestPolling(){if(tikoraGuestPollTimer){clearInterval(tikoraGuestPollTimer);tikoraGuestPollTimer=null}tikoraGuestPollBusy=false}
async function createTikoraGuestInvite(direction,guestId){
 if(!tikoraLiveRecord?.id||!guestId)throw new Error("Aktif yayın veya kullanıcı bulunamadı");
 const r=await client.rpc("create_live_guest_invite",{p_live_id:tikoraLiveRecord.id,p_guest_id:guestId,p_direction:direction});
 if(r.error)throw r.error;return r.data;
}
async function connectTikoraAsGuest(){
 const live=tikoraLiveRecord;
 const token=await client.functions.invoke("jaas-token",{body:{roomName:live.stream_url,displayName:profile?.display_name||profile?.username||"TIKORA konuğu"}});
 if(token.error||!token.data?.token||!token.data?.appId)throw new Error(token.data?.error||token.error?.message||"Konuk yetkisi alınamadı");
 if(tikoraLiveApi){try{tikoraLiveApi.dispose()}catch{}tikoraLiveApi=null}
 tikoraLiveGuestMode=true;
 $("liveActions").innerHTML='<button type="button" class="liveControlBtn" data-live-command="toggleAudio">🎙 Mikrofon</button><button type="button" class="liveControlBtn" data-live-command="toggleVideo">📷 Kamera</button><button type="button" class="liveControlBtn" id="liveChatMuteBtn">🔕 Sohbeti sustur</button><button type="button" class="liveControlBtn" data-live-command="toggleTileView">▦ Katılımcılar</button><button type="button" id="liveLeaveBtn" class="secondary liveEndControl">Konukluktan ayrıl</button>';
 await mountTikoraJitsi(live.stream_url,false,token.data.token,token.data.appId,true);
 toast("Konuk olarak yayına bağlandın");
}
async function pollTikoraGuestInvites(){
 if(tikoraGuestPollBusy||!user?.id||!tikoraLiveRecord?.id)return;
 tikoraGuestPollBusy=true;
 try{
  const hostMode=tikoraLiveRecord.user_id===user.id;
  const q=await client.from("live_guest_invites").select("id,guest_id,host_id,direction,status").eq("live_id",tikoraLiveRecord.id).eq("status","pending");
  if(q.error)throw q.error;
  for(const invite of q.data||[]){
   if(hostMode&&invite.direction==="guest_request"&&invite.host_id===user.id){
    const p=await client.from("profiles").select("username,display_name").eq("id",invite.guest_id).maybeSingle();
    const name=p.data?.display_name||p.data?.username||"Bir kullanıcı";
    const accept=confirm(name+" konuk olmak istiyor. Kabul edilsin mi?");
    const r=await client.rpc("respond_live_guest_invite",{p_invite_id:invite.id,p_accept:accept});
    if(r.error)toast("İstek yanıtlanamadı: "+r.error.message);
    else toast(accept?name+" konuk olarak kabul edildi":"Konuk isteği reddedildi");
   }else if(!hostMode&&invite.guest_id===user.id&&invite.direction==="host_invite"){
    const accept=confirm("Yayıncı seni konuk olarak davet ediyor. Kabul ediyor musun?");
    const r=await client.rpc("respond_live_guest_invite",{p_invite_id:invite.id,p_accept:accept});
    if(r.error)throw r.error;
    if(accept){await connectTikoraAsGuest();stopTikoraGuestPolling();break}
    toast("Konuk daveti reddedildi");
   }
  }
  if(hostMode){
   const guests=await client.from("live_guest_invites").select("id,guest_id").eq("live_id",tikoraLiveRecord.id).eq("status","accepted");
   const box=$("liveGuestList");
   if(!guests.error&&box)box.innerHTML=(guests.data||[]).map(g=>'<button type="button" class="liveControlBtn" data-remove-live-guest="'+esc(g.id)+'">Konuk çıkar · '+esc(g.guest_id.slice(0,8))+'</button>').join("");
  }
 }catch(e){console.warn("Konuk davet kontrolü:",e)}
 finally{tikoraGuestPollBusy=false}
}
function startTikoraGuestPolling(){stopTikoraGuestPolling();pollTikoraGuestInvites();tikoraGuestPollTimer=setInterval(pollTikoraGuestInvites,4000)}
async function inviteTikoraGuest(){
 const name=prompt("Davet edeceğin kişinin kullanıcı adını yaz:");
 if(!name)return;
 const p=await client.from("profiles").select("id").ilike("username",name.trim().replace(/^@/,"")).maybeSingle();
 if(p.error||!p.data){toast("Kullanıcı bulunamadı");return}
 try{await createTikoraGuestInvite("host_invite",p.data.id);toast("Konuk daveti gönderildi")}
 catch(e){toast(e.message||"Davet gönderilemedi")}
}
function openLiveScreen(opts={}){
 // Use the same navigation/history mechanism as every other app screen.
 showScreen("live",opts);
}
async function loadLiveStreams(){
 const box=$("liveList"),status=$("liveStatus");if(box){box.innerHTML="";box.hidden=true}
 if(!user){if(status){status.textContent="Canlı yayınları görmek ve yayın açmak için giriş yapmalısın.";status.hidden=false}return}
 if(status){status.textContent="";status.hidden=true}
 // Eski/yarım kalmış oturum kayıtları canlı yayın gibi gösterilmesin.
 // 3 saatten eski kayıtlar listeye alınmaz; aktif yayın başlatma akışı değişmez.
 const liveCutoff=new Date(Date.now()-3*60*60*1000).toISOString();
 const own=await client.from("live_streams").select("id,title,stream_url,status,started_at,user_id").eq("status","live").gte("started_at",liveCutoff).order("started_at",{ascending:false}).limit(30);
 if(own.error){if(status){status.textContent="Canlı yayın listesi alınamadı: "+own.error.message;status.hidden=false}return}
 const rows=own.data||[];
 const watchableRows=rows.filter(x=>x.user_id!==user.id&&x.id&&x.stream_url);
 const hostingOwnLive=!!(tikoraLiveRecord?.user_id===user.id&&tikoraLiveRecord?.status!=="ended");
 if(!watchableRows.length){
  if(status){status.textContent="";status.hidden=true}
  if(box){box.innerHTML="";box.hidden=true}
  return;
 }
 const ids=[...new Set(watchableRows.map(x=>x.user_id).filter(Boolean))];
 const profilesResult=ids.length?await client.from("profiles").select("id,username,display_name,avatar_url").in("id",ids):{data:[],error:null};
 const profileById=new Map((profilesResult.data||[]).map(p=>[p.id,p]));
 if(status){status.textContent="Şu anda "+watchableRows.length+" canlı yayın var.";status.hidden=false}
 if(box){
  box.innerHTML=watchableRows.map(x=>{
   const host=profileById.get(x.user_id);
   const hostName=host?.display_name||host?.username||"Yayıncı";
   const title=x.title||"Canlı yayın";
   return '<div class="liveCard"><span>🔴 '+esc(hostName)+' · '+esc(title)+'</span><button type="button" data-join-live="'+esc(x.id)+'">Katıl</button></div>';
  }).join("");
  box.hidden=false;
 }
}
async function notifyLiveFollowers(live){
 try{
  const result=await client.rpc("notify_live_followers",{p_live_id:live.id});
  if(result.error)throw result.error;
  return Number(result.data||0);
 }catch(error){
  console.error("Canlı yayın takipçi bildirimleri gönderilemedi:",error);
  toast("Yayın başladı ancak takipçi bildirimleri gönderilemedi");
  return 0;
 }
}
function ensureTikoraLiveDom(){
 let screen=document.getElementById("live");
 const main=document.querySelector("main")||document.getElementById("app");
 if(!screen){
  if(!main)throw new Error("Canlı yayın ekranı oluşturulamadı");
  screen=document.createElement("section");
  screen.id="live";screen.className="screen";screen.hidden=true;
  main.appendChild(screen);
 }
 let status=document.getElementById("liveStatus");
 if(!status){status=document.createElement("div");status.id="liveStatus";status.className="liveStatus";status.textContent="Canlı yayın hazırlanıyor…";screen.appendChild(status)}
 let actions=document.getElementById("liveActions");
 if(!actions){actions=document.createElement("div");actions.id="liveActions";actions.className="liveActions";screen.appendChild(actions)}
 let room=document.getElementById("liveRoom");
 if(!room){room=document.createElement("div");room.id="liveRoom";room.className="liveRoom";room.hidden=true;screen.appendChild(room)}
 let list=document.getElementById("liveList");
 if(!list){list=document.createElement("div");list.id="liveList";list.className="liveList";screen.appendChild(list)}
 let chatFeed=document.getElementById("liveChatFeed");
 if(!chatFeed){chatFeed=document.createElement("div");chatFeed.id="liveChatFeed";chatFeed.className="liveChatFeed";chatFeed.setAttribute("aria-live","polite");screen.appendChild(chatFeed)}
 let chatComposer=document.getElementById("liveChatComposer");
 if(!chatComposer){chatComposer=document.createElement("form");chatComposer.id="liveChatComposer";chatComposer.className="liveChatComposer";chatComposer.innerHTML='<input id="liveChatInput" type="text" maxlength="300" autocomplete="off" placeholder="Yorum yaz…"><button id="liveChatSend" type="submit" aria-label="Yorumu gönder">➤</button>';chatComposer.addEventListener("submit",event=>{event.preventDefault();sendTikoraLiveComment()});screen.appendChild(chatComposer)}
 return {screen,status,actions,room,list,chatFeed,chatComposer};
}
let tikoraLiveStarting=false;
function prepareTikoraLiveScreen(){
 const liveDom=ensureTikoraLiveDom();
 if(window.tikoraCurrentScreen!=="live")window.tikoraLiveReturnScreen=window.tikoraCurrentScreen||"profile";
 if(window.tikoraCurrentScreen!=="live")showScreen("live");
 liveDom.room.hidden=true;liveDom.room.innerHTML="";
 liveDom.status.hidden=false;liveDom.status.textContent="Yayına başlamadan önce hazır olduğundan emin ol.";
 liveDom.actions.innerHTML='<button type="button" id="liveStartBtn" class="liveControlBtn liveStartControl">🔴 Canlı yayına başla</button>';
 document.body.classList.remove("tikora-live-mode");
 const nav=document.getElementById("nav");if(nav){nav.hidden=false;nav.style.setProperty("display","flex","important");}
 // Prepare the room authorization while the host is on the explicit live-start screen.
 // This does not open the camera, microphone, or create a public live_streams record.
 if(user?.id){
  const host=user,roomName="tikora-"+user.id.replace(/-/g,"")+"-"+Date.now().toString(36);
  const prepared={userId:user.id,roomName,createdAt:Date.now(),promise:null};
  prepared.promise=client.functions.invoke("jaas-token",{body:{roomName,displayName:profile?.display_name||profile?.username||user.user_metadata?.username||"TIKORA kullanıcısı"}});
  window.tikoraPreparedLiveAuth=prepared;
  prepared.promise.catch(error=>console.warn("Canlı yayın yetkisi önceden hazırlanamadı; başlatma sırasında tekrar denenecek:",error));
 }
}
async function startTikoraLive(){
 let liveDom;
 try{liveDom=ensureTikoraLiveDom()}catch(domError){toast("Canlı yayın alanı oluşturulamadı: "+(domError?.message||"Bilinmeyen hata"));console.error(domError);return}
 let status=liveDom.status,room=liveDom.room,actions=liveDom.actions;
 if(tikoraLiveStarting)return;
 tikoraLiveStarting=true;
 const btn=$("liveStartBtn");if(btn)btn.disabled=true;
 let host=null;
 try{
  // Auth state may still be restoring when the story picker is tapped.
  // Rehydrate the signed-in user from Supabase before deciding the host is logged out.
  if(!user){
   const sessionResult=await client.auth.getSession();
   if(sessionResult.error)throw sessionResult.error;
   if(sessionResult.data?.session?.user)user=sessionResult.data.session.user;
  }
  if(!user?.id)throw new Error("Oturum bulunamadı. Hesabından çıkış yapıp tekrar giriş yap.");
  host=user;
  try{if(window.tikoraCurrentScreen!=="live")showScreen("live")}catch(navigationError){console.warn("Canlı yayın ekranı geçişi başarısız; sunucu istekleri yine de sürdürülecek:",navigationError)}
  // The Live screen may already be open from the manual-start page, which
  // deliberately removed live mode. Re-enter immersive mode immediately,
  // before any network/Jitsi wait, so the control panel never flashes at top.
  document.body.classList.add("tikora-live-mode");
  const liveNav=document.getElementById("nav");
  if(liveNav){liveNav.hidden=true;liveNav.style.setProperty("display","none","important");}
  if(status){status.hidden=true;status.textContent="";}

  // Download Jitsi while the existing secure record/token setup is running.
  preloadTikoraJitsi().catch(error=>console.warn("Jitsi ön yüklemesi başarısız; normal bağlantı denenecek:",error));
  const prepared=window.tikoraPreparedLiveAuth;
  const usePrepared=!!(prepared&&prepared.userId===host.id&&Date.now()-prepared.createdAt<90000);
  const roomName=usePrepared?prepared.roomName:"tikora-"+host.id.replace(/-/g,"")+"-"+Date.now().toString(36);
  const requestLiveToken=()=>client.functions.invoke("jaas-token",{body:{roomName,displayName:profile?.display_name||profile?.username||host.user_metadata?.username||"TIKORA kullanıcısı"}});const tokenPromise=usePrepared?prepared.promise.then(result=>result?.error?requestLiveToken():result).catch(()=>requestLiveToken()):requestLiveToken();
  window.tikoraPreparedLiveAuth=null;
  const title="TIKORA Canlı";
  // Create the live record first; never open a room that is not registered as live.
  console.info("TIKORA LIVE: sending live_streams insert", {user_id:host.id,roomName,usingPreparedAuthorization:usePrepared});
  const [ins,tokenResult]=await Promise.all([client.from("live_streams").insert({user_id:host.id,title,stream_url:roomName,status:"live",started_at:new Date().toISOString()}).select("id,title,stream_url,status,user_id").single(),tokenPromise]);if(ins.error)throw new Error("Yayın kaydı oluşturulamadı: "+ins.error.message);tikoraLiveRecord=ins.data;console.info("TIKORA LIVE: live_streams insert succeeded", {liveId:ins.data?.id});if(status)status.textContent="JaaS yayın yetkisi alınıyor…";console.info("TIKORA LIVE: jaas-token response received", {hasToken:!!tokenResult.data?.token,hasAppId:!!tokenResult.data?.appId});if(tokenResult.error){console.error("TIKORA LIVE: jaas-token request failed",tokenResult.error);throw new Error(tokenResult.data?.error||tokenResult.error.message||"Canlı yayın yetkisi alınamadı")}
  if(tokenResult.error){console.error("TIKORA LIVE: jaas-token request failed",tokenResult.error);throw new Error(tokenResult.data?.error||tokenResult.error.message||"Canlı yayın yetkisi alınamadı")}
  console.info("TIKORA LIVE: jaas-token response received", {hasToken:!!tokenResult.data?.token,hasAppId:!!tokenResult.data?.appId});
  if(!tokenResult.data?.token||!tokenResult.data?.appId)throw new Error(tokenResult.data?.error||"JaaS yetkilendirme yanıtı eksik");
  if(status)status.textContent="Canlı yayına başla";
  // Keep an explicit end control available even while the Jitsi pre-join
  // screen is waiting for the host to press "Join meeting".
  if(actions)actions.innerHTML='<button type="button" class="liveControlBtn" data-live-command="toggleAudio" aria-label="Mikrofonu aç veya kapat">🎙 Mikrofon</button><button type="button" class="liveControlBtn" data-live-command="toggleVideo" aria-label="Kamerayı aç veya kapat">📷 Kamera</button><button type="button" class="liveControlBtn" id="liveCameraFlipBtn" aria-label="Kamerayı çevir">🔄 Kamerayı çevir</button><button type="button" class="liveControlBtn" id="liveChatMuteBtn" aria-label="Sohbeti sustur">🔕 Sohbeti sustur</button><button type="button" class="liveControlBtn" data-live-command="toggleTileView" aria-label="Katılımcıları göster">▦ Katılımcılar</button><button type="button" class="liveControlBtn liveInviteBtn" id="liveInviteBtn" aria-label="Arkadaş davet et">＋ Arkadaş davet et</button><button type="button" class="liveControlBtn" id="liveGuestInviteBtn">＋ Konuk davet et</button><div id="liveGuestList"></div><button type="button" id="liveEndBtn" class="secondary liveEndControl">Yayını bitir</button>';
  await mountTikoraJitsi(roomName,true,tokenResult.data.token,tokenResult.data.appId);
  startTikoraGuestPolling();
  // Notifications are best-effort: a notification/RPC outage must never
  // terminate an already-connected live broadcast.
  try{await notifyLiveFollowers(ins.data)}catch(notificationError){console.warn("Canlı yayın başladı ancak takipçi bildirimi gönderilemedi:",notificationError)}
  if(status)status.textContent="Canlı yayın başladı.";
  loadLiveStreams().catch(error=>console.error("Canlı yayın listesi yenilenemedi:",error));
 }catch(e){
  console.error("Canlı yayın başlatılamadı",e);
  if(tikoraLiveApi){try{tikoraLiveApi.dispose()}catch{}tikoraLiveApi=null}window.tikoraLiveJoined=false;
  if(tikoraLiveRecord?.id&&host?.id&&tikoraLiveRecord.user_id===host.id){
   const cleanup=await client.from("live_streams").update({status:"ended",ended_at:new Date().toISOString()}).eq("id",tikoraLiveRecord.id).eq("user_id",host.id);
   if(cleanup.error)console.error("Başarısız yayın kaydı kapatılamadı:",cleanup.error);
   tikoraLiveRecord=null;
  }
  if(room){room.hidden=true;room.innerHTML=""}
  document.body.classList.remove("tikora-live-mode");
  const failedLiveNav=document.getElementById("nav");
  if(failedLiveNav){failedLiveNav.hidden=false;failedLiveNav.style.setProperty("display","flex","important");}
  if(status){status.hidden=false;status.textContent="Yayın başlatılamadı: "+(e?.message||"Kamera, mikrofon veya bağlantı hatası");}
  toast("Canlı yayın açılamadı: "+(e?.message||"Bilinmeyen hata"));
  if(actions)actions.innerHTML='';
 }finally{
  tikoraLiveStarting=false;
  const currentBtn=$("liveStartBtn");if(currentBtn)currentBtn.disabled=false;
  clearTimeout(window.tikoraLiveNavigationTimer);
  window.tikoraLiveNavigationTimer=setTimeout(()=>{
   window.tikoraLiveNavigationPending=false;
   window.tikoraStoryLiveTransition=false;
   window.tikoraLiveTransitionGuardUntil=0;
  },12000);
 }
}
function preloadTikoraJitsi(){
 if(window.JitsiMeetExternalAPI)return Promise.resolve();
 if(window.tikoraJitsiLoadPromise)return window.tikoraJitsiLoadPromise;
 const existing=document.querySelector('script[data-tikora-jitsi="1"]');
 window.tikoraJitsiLoadPromise=new Promise((resolve,reject)=>{
  const script=existing||document.createElement("script");
  if(!script.src)script.src="https://8x8.vc/vpaas-magic-cookie-f02a298607a746de8295b787d67a195c/external_api.js";
  script.async=true;script.dataset.tikoraJitsi="1";
  script.onload=()=>resolve();
  script.onerror=()=>{script.remove();window.tikoraJitsiLoadPromise=null;reject(new Error("Canlı yayın servisine bağlanılamadı"));};
  if(!existing)document.head.appendChild(script);
 });
 return window.tikoraJitsiLoadPromise;
}
async function switchTikoraLiveCamera(){
 if(!tikoraLiveApi||!window.tikoraLiveJoined){toast("Kamera bağlantısı henüz hazır değil");return}
 try{
  if(typeof tikoraLiveApi.getAvailableDevices!=="function"||typeof tikoraLiveApi.setVideoInputDevice!=="function")throw new Error("Jitsi kamera değiştirme desteği bulunamadı");
  const available=await tikoraLiveApi.getAvailableDevices();
  const cameras=Array.isArray(available?.videoInput)?available.videoInput:[];
  if(cameras.length<2){toast("Arka kamera bulunamadı veya kamera izni verilmedi");return}
  let currentId=window.tikoraLiveSelectedCameraId||null;
  if(typeof tikoraLiveApi.getCurrentDevices==="function"){
   try{const active=await tikoraLiveApi.getCurrentDevices();currentId=active?.videoInput?.deviceId||currentId}catch(deviceError){console.warn("Aktif kamera bilgisi alınamadı:",deviceError)}
  }
  let index=cameras.findIndex(device=>device.deviceId===currentId);
  if(index<0)index=0;
  const next=cameras[(index+1)%cameras.length];
  if(!next?.deviceId)throw new Error("Seçilen kameranın cihaz kimliği alınamadı");
  await tikoraLiveApi.setVideoInputDevice(next.label||next.deviceId,next.deviceId);
  window.tikoraLiveSelectedCameraId=next.deviceId;
  const backCamera=/back|rear|environment|arka/i.test(String(next.label||""));
  toast(backCamera?"Arka kameraya geçildi":"Ön kamera seçildi");
 }catch(error){console.error("Kamera değiştirilemedi:",error);toast("Kamera değiştirilemedi: "+(error?.message||"Kamera iznini kontrol et"))}
}
function renderTikoraLiveComment(event){
 const feed=document.getElementById("liveChatFeed");if(!feed||!event||event.privateMessage)return;
 const message=String(event.message||"").trim();if(!message)return;
 const row=document.createElement("div");row.className="liveChatComment";
 const name=document.createElement("b");name.textContent=String(event.nick||"Kullanıcı").slice(0,32);
 const body=document.createElement("span");body.textContent=message.slice(0,300);row.append(name,body);feed.appendChild(row);
 while(feed.children.length>35)feed.firstElementChild.remove();feed.scrollTop=feed.scrollHeight;
}
function setTikoraLiveChatMuted(muted){
 window.tikoraLiveChatMuted=!!muted;
 const feed=document.getElementById("liveChatFeed"),composer=document.getElementById("liveChatComposer"),button=document.getElementById("liveChatMuteBtn");
 if(feed)feed.hidden=!!muted;if(composer)composer.hidden=!!muted;
 if(button){button.textContent=muted?"🔔 Sohbeti aç":"🔕 Sohbeti sustur";button.setAttribute("aria-label",muted?"Sohbeti aç":"Sohbeti sustur");}
}
async function sendTikoraLiveComment(){
 const input=document.getElementById("liveChatInput"),message=String(input?.value||"").trim();
 if(!message)return;
 if(!tikoraLiveApi||!window.tikoraLiveJoined){toast("Sohbet bağlantısı henüz hazır değil");return;}
 try{tikoraLiveApi.executeCommand("sendChatMessage",message,"",true);renderTikoraLiveComment({nick:profile?.display_name||profile?.username||"Sen",message});if(input)input.value="";}
 catch(error){console.error("Canlı yayın yorumu gönderilemedi:",error);toast("Yorum gönderilemedi");}
}
function setTikoraLiveControlsVisible(visible){
 const actions=document.getElementById("liveActions");
 const composer=document.getElementById("liveChatComposer");
 if(actions){actions.classList.toggle("live-controls-hidden",!visible);actions.setAttribute("aria-hidden",String(!visible));}
 if(composer){
  composer.classList.toggle("live-chat-above-controls",!!visible);
  if(visible&&actions){
   const height=Math.ceil(actions.getBoundingClientRect().height||actions.offsetHeight||0);
   document.getElementById("live")?.style.setProperty("--tikora-live-actions-offset",(height+22)+"px");
  }
 }
}
function ensureTikoraLiveTapToggle(){
 const screen=document.getElementById("live");if(!screen)return null;
 let tap=document.getElementById("liveTapToggle");
 if(!tap){tap=document.createElement("button");tap.type="button";tap.id="liveTapToggle";tap.className="liveTapToggle";tap.setAttribute("aria-label","Canlı yayın kontrollerini göster veya gizle");tap.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();const actions=document.getElementById("liveActions");setTikoraLiveControlsVisible(!!actions?.classList.contains("live-controls-hidden"));});screen.appendChild(tap);}
 return tap;
}
function mountTikoraJitsi(roomName,isHost,jwt,appId,isGuest=false){
 const room=ensureTikoraLiveDom().room;
 if(!room)return Promise.reject(new Error("Canlı yayın alanı oluşturulamadı"));
 room.hidden=false;room.innerHTML="";
 return new Promise((resolve,reject)=>{
  let settled=false;
  const fail=error=>{if(settled)return;settled=true;reject(error instanceof Error?error:new Error(String(error||"Jitsi başlatılamadı")))};
  const launch=()=>{
   if(settled)return;
   if(!window.JitsiMeetExternalAPI){fail(new Error("Canlı yayın servisi yüklenemedi"));return}
   try{
    if(!jwt||!appId){fail(new Error("JaaS yayın yetkisi eksik"));return}
    tikoraLiveApi=new window.JitsiMeetExternalAPI("8x8.vc",{roomName:appId+"/"+roomName,jwt,parentNode:room,width:"100%",height:"100%",configOverwrite:{prejoinConfig:{enabled:false},subject:"",hideConferenceSubject:true,disableSelfView:false,disableSelfViewSettings:false,notifications:[],disabledNotifications:["notify.grantedTo","notify.moderator","notify.newDeviceAudioTitle","notify.newDeviceCameraTitle"],startWithAudioMuted:!isHost&&!isGuest,startWithVideoMuted:!isHost&&!isGuest,disableDeepLinking:true,enableWelcomePage:false,toolbarButtons:[]},interfaceConfigOverwrite:{TOOLBAR_ALWAYS_VISIBLE:false,SHOW_JITSI_WATERMARK:false,SHOW_BRAND_WATERMARK:false,DISABLE_JOIN_LEAVE_NOTIFICATIONS:true}});
    tikoraLiveApi.addListener("videoConferenceJoined",()=>{window.tikoraLiveJoined=true;if(window.tikoraCurrentScreen!=="live")showScreen("live");document.body.classList.add("tikora-live-mode");const nav=document.getElementById("nav");if(nav){nav.hidden=true;nav.style.setProperty("display","none","important");}const status=document.getElementById("liveStatus");if(status)status.hidden=true;ensureTikoraLiveTapToggle();setTikoraLiveChatMuted(false);setTikoraLiveControlsVisible(true);if(!settled){settled=true;resolve(true)}});
    tikoraLiveApi.addListener("incomingMessage",event=>renderTikoraLiveComment(event));
    tikoraLiveApi.addListener("readyToClose",()=>{if(isHost)endTikoraLive()});
    tikoraLiveApi.addListener("errorOccurred",event=>{console.error("Jitsi hata olayı:",event);if(!settled)fail(new Error(event?.message||"Canlı yayın bağlantısı kurulamadı"))});
    // Prejoin is explicitly disabled with the current JaaS option; the
    // conference joins automatically after camera/microphone permission.
    // Create the tap surface immediately, not only after the joined event.
    ensureTikoraLiveTapToggle();
    setTikoraLiveControlsVisible(true);
   }catch(error){fail(error)}
  };
  preloadTikoraJitsi().then(launch).catch(error=>{window.tikoraJitsiLoadPromise=null;fail(error)});
 });
}
async function joinTikoraLive(id){
 const q=await client.from("live_streams").select("id,title,stream_url,status,user_id").eq("id",id).eq("status","live").maybeSingle();
 if(q.error||!q.data){toast("Bu yayın artık aktif değil");loadLiveStreams();return}
 const ins=await client.from("live_viewers").insert({live_id:id,user_id:user.id});
 if(ins.error&&!String(ins.error.code||"").includes("23505"))console.warn("İzleyici kaydı:",ins.error.message);
 tikoraLiveRecord=q.data;const status=$("liveStatus");if(status)status.textContent="Canlı yayın yetkisi alınıyor…";
 const tokenResult=await client.functions.invoke("jaas-token",{body:{roomName:q.data.stream_url,displayName:profile?.display_name||profile?.username||"TIKORA kullanıcısı"}});
 if(tokenResult.error||!tokenResult.data?.token||!tokenResult.data?.appId){if(status)status.textContent="Yayına katılınamadı: "+(tokenResult.data?.error||tokenResult.error?.message||"Yetki alınamadı");return}
 if(status)status.textContent="Şu an "+(q.data.title||"canlı yayın")+" izliyorsun.";
 $("liveActions").innerHTML='<button type="button" class="liveControlBtn" data-live-command="toggleAudio">🎙 Mikrofon</button><button type="button" class="liveControlBtn" data-live-command="toggleVideo">📷 Kamera</button><button type="button" class="liveControlBtn" id="liveChatMuteBtn" aria-label="Sohbeti sustur">🔕 Sohbeti sustur</button><button type="button" class="liveControlBtn" data-live-command="toggleTileView">▦ Katılımcılar</button><button type="button" class="liveControlBtn" id="liveGiftBtn">🎁 Hediye gönder</button><button type="button" class="liveControlBtn" id="liveGuestRequestBtn">＋ Konuk olma isteği gönder</button><button type="button" id="liveLeaveBtn" class="secondary liveEndControl">Yayından ayrıl</button>';
 await mountTikoraJitsi(q.data.stream_url,false,tokenResult.data.token,tokenResult.data.appId);
 startTikoraGuestPolling();
}
async function endTikoraLive(){
 stopTikoraGuestPolling();tikoraLiveGuestMode=false;
 if(tikoraLiveApi){try{tikoraLiveApi.dispose()}catch{}tikoraLiveApi=null}
 if(tikoraLiveRecord?.id&&tikoraLiveRecord.user_id===user?.id){
  const r=await client.from("live_streams").update({status:"ended",ended_at:new Date().toISOString()}).eq("id",tikoraLiveRecord.id).eq("user_id",user.id);
  if(r.error)console.error("Yayın kapatma kaydı:",r.error);
 }
 tikoraLiveRecord=null;window.tikoraLiveJoined=false;window.tikoraLiveChatMuted=false;document.getElementById("liveTapToggle")?.remove();document.getElementById("liveChatFeed")?.replaceChildren();document.getElementById("liveChatComposer")?.setAttribute("hidden","");if($("liveRoom")){$("liveRoom").hidden=true;$("liveRoom").innerHTML=""}
 if($("liveActions"))$("liveActions").innerHTML='';
 if($("liveStatus")){$("liveStatus").hidden=false;$("liveStatus").textContent="Yayın sona erdi.";}
 document.body.classList.remove("tikora-live-mode");
 const liveNav=$("nav");if(liveNav){liveNav.hidden=false;liveNav.style.setProperty("display","flex","important");}
 loadLiveStreams();
}

/* Delegated navigation: stable even after screens are re-rendered */
document.addEventListener("click",event=>{const ma=event.target.closest("[data-message-action]");if(ma){event.preventDefault();chatMessageAction(ma.dataset.messageAction,ma.dataset.messageId);return;}
 const menuToggle=event.target.closest("#profileTopIdentity");
 const modeButton=event.target.closest("#feedModeMenu [data-feed-mode]");
 const menu=$("feedModeMenu");
 if(menuToggle){
  event.preventDefault();
  if(menu){menu.hidden=!menu.hidden;menuToggle.setAttribute("aria-expanded",String(!menu.hidden));}
  return;
 }
 if(modeButton){
  event.preventDefault();
  window.tikoraFeedMode=modeButton.dataset.feedMode;
  if(menu)menu.hidden=true;
  $("profileTopIdentity")?.setAttribute("aria-expanded","false");
  if($("feed"))delete $("feed").dataset.loaded;
  loadFeed(true);
  return;
 }
 if(menu&&!menu.hidden&&!event.target.closest("#feedModeMenu")){menu.hidden=true;$("profileTopIdentity")?.setAttribute("aria-expanded","false");}
 const navButton=event.target.closest("#nav [data-screen]");
 if(navButton){event.preventDefault();document.querySelectorAll("#nav button").forEach(b=>b.classList.toggle("active",b===navButton));showScreen(navButton.dataset.screen);return;}
 if(event.target.closest("#addBtn")){event.preventDefault();if(user&&$("postDialog")&&!$("postDialog").open)$("postDialog").showModal();return;}
 if(event.target.closest("#notificationsBtn")){event.preventDefault();if(user)showScreen("notifications");return;}
 if(event.target.closest("#liveStartBtn")){event.preventDefault();event.stopPropagation();startTikoraLive();return;}
 if(event.target.closest("#liveInviteBtn")){event.preventDefault();event.stopPropagation();shareTikoraLiveInvite().catch(error=>{console.error("Canlı yayın daveti açılamadı:",error);toast("Davet açılamadı: "+(error?.message||"Tekrar dene"))});return;}
 if(event.target.closest("#liveGuestInviteBtn")){event.preventDefault();inviteTikoraGuest();return;}
 if(event.target.closest("#liveGiftBtn")){event.preventDefault();tikoraGiftSystem.openGiftTray();return;}
 if(event.target.closest("#liveGuestRequestBtn")){event.preventDefault();createTikoraGuestInvite("guest_request",tikoraLiveRecord?.user_id).then(()=>toast("Konuk olma isteğin gönderildi")).catch(e=>toast(e.message||"İstek gönderilemedi"));return;}
 const removeGuest=event.target.closest("[data-remove-live-guest]");
 if(removeGuest){event.preventDefault();client.rpc("remove_live_guest",{p_invite_id:removeGuest.dataset.removeLiveGuest}).then(r=>{if(r.error)throw r.error;toast("Konuk yayından çıkarıldı");pollTikoraGuestInvites()}).catch(e=>toast(e.message||"Konuk çıkarılamadı"));return;}
 if(event.target.closest("#liveCameraFlipBtn")){event.preventDefault();switchTikoraLiveCamera();return;}
 if(event.target.closest("#liveChatMuteBtn")){event.preventDefault();setTikoraLiveChatMuted(!window.tikoraLiveChatMuted);return;}
 if(event.target.closest("#liveChatComposer")){event.preventDefault();sendTikoraLiveComment();return;}
 const liveCommand=event.target.closest("[data-live-command]");
 if(liveCommand){event.preventDefault();const command=liveCommand.dataset.liveCommand;if(!tikoraLiveApi){toast("Yayın kontrolleri henüz hazır değil");return}try{if(command==="invite"){shareTikoraInviteLink();return;}if(!window.tikoraLiveJoined){toast("Canlı yayın bağlantısı kuruluyor, biraz bekle");return;}tikoraLiveApi.executeCommand(command);}catch(commandError){console.error("Canlı yayın kontrolü çalıştırılamadı:",command,commandError);toast("Bu yayın kontrolü şu anda kullanılamıyor")}return;}
 if(event.target.closest("#liveEndBtn")){event.preventDefault();endTikoraLive();return;}
 if(event.target.closest("#liveLeaveBtn")){event.preventDefault();stopTikoraGuestPolling();tikoraLiveGuestMode=false;if(tikoraLiveApi){try{tikoraLiveApi.dispose()}catch{}tikoraLiveApi=null}window.tikoraLiveJoined=false;window.tikoraLiveChatMuted=false;document.getElementById("liveTapToggle")?.remove();document.getElementById("liveChatFeed")?.replaceChildren();$("liveRoom").hidden=true;$("liveActions").innerHTML='<button type="button" id="liveStartBtn">Canlı yayın başlat</button>';document.body.classList.remove("tikora-live-mode");const liveNav=$("nav");if(liveNav){liveNav.hidden=false;liveNav.style.setProperty("display","flex","important");}loadLiveStreams();return;}
 const liveJoin=event.target.closest("[data-join-live]");
 if(liveJoin){event.preventDefault();joinTikoraLive(liveJoin.dataset.joinLive);return;}
});
$("publish").onclick=publish;
const postEditorHost=$("postMediaEditor");if(postEditorHost){postEditorHost.innerHTML=tikoraEditorMarkup("post");postEditorHost.hidden=true;window.__tikoraPostEditorState=tikoraBindMediaEditor(postEditorHost,"post",v=>{window.__tikoraPostEditorState=v});$("media").addEventListener("change",()=>{const f=$("media").files?.[0];postEditorHost.hidden=!(f&&f.type.startsWith("image/"))})}$("storyAdd").onclick=addStory;
// Login button was missing its click binding: connect the visible button to the real login flow.
// The button already has its onclick handler above; do not attach a second login request.
["email","password"].forEach(id=>$(id)?.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();signInWithIdentifier()}}));
function warmUsernameLogin(){
 const now=Date.now();
 if(window.tikoraLoginWarmupPromise&&now-(window.tikoraLoginWarmupAt||0)<45000)return window.tikoraLoginWarmupPromise;
 window.tikoraLoginWarmupAt=now;
 window.tikoraLoginWarmupPromise=client.functions.invoke("username-login",{body:{username:"x",password:"x"}}).catch(()=>null);
 return window.tikoraLoginWarmupPromise;
}
["email","password"].forEach(id=>{
 const field=$(id);if(!field)return;
 field.addEventListener("focus",()=>warmUsernameLogin());
 field.addEventListener("input",()=>{if(Date.now()-(window.tikoraLoginWarmupAt||0)>=45000)warmUsernameLogin()});
});
warmUsernameLogin();
client.auth.getSession().then(async({data,error})=>{if(user)return;if(data?.session){user=data.session.user;await afterAuth()}else if(!user)authView(false);if(error)console.warn("Oturum kontrolü başarısız",error)}).catch(error=>{if(!user)authView(false);console.warn("Oturum kontrolü başarısız",error)});
