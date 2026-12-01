import { initCommunityGroups } from "./community-groups.js";

// TIKORA platform features - isolated, additive module.
// This module intentionally does not alter existing post, profile, message, or media records.
const STYLE_ID = "tikora-platform-feature-style";
const SCREEN_ID = "tikora-platform";
let activeRuntime = null;
let initialized = false;

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[ch]));

function addStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    #tikora-platform { padding: 16px; padding-bottom: 28px; color:#202124; }
    .tkp-group-row { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 0; border-bottom:1px solid var(--border,#eee); }
    .tkp-group-row:last-child { border-bottom:0; }
    .tkp-group-copy { min-width:0; }
    .tkp-group-copy p { margin:5px 0 0; }
    .tkp-group-action { flex-shrink:0; }
    .tkp-secondary { border:1px solid #d0d5dd; border-radius:10px; padding:8px 11px; background:#fff; color:#30343a; font-weight:700; }
    #tkp-groups input,#tkp-groups textarea { display:block; width:100%; box-sizing:border-box; margin:6px 0 12px; padding:11px; border:1px solid #d0d5dd; border-radius:10px; background:#fff; color:#202124; font:inherit; }
    .tkp-group-message { padding:9px 0; border-bottom:1px solid var(--border,#eee); overflow-wrap:anywhere; }
    .tkp-group-message p { margin:5px 0; }
    #tkp-group-message-form { display:flex; gap:8px; align-items:center; }
    #tkp-group-message-form input { flex:1; min-width:0; margin:8px 0 0; }
    #tkp-group-message-form button { flex-shrink:0; }
    .tkp-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
    .tkp-head h2 { margin:0; font-size:22px; color:#202124!important; }
    .tkp-muted { color:#62676f!important; font-size:13px; }
    .tkp-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
    .tkp-card { min-width:0; border:1px solid var(--border,#e7e7e7); border-radius:15px; padding:14px; background:var(--card,#fff); margin-bottom:12px; color:#202124!important; }
    .tkp-card h3 { margin:0 0 9px; font-size:15px; color:#202124!important; }
    .tkp-card p,.tkp-card b,.tkp-card span { color:#30343a; }
    .tkp-card .tkp-muted,.tkp-card .tkp-note { color:#62676f!important; }
    .tkp-value { font-size:23px; font-weight:800; display:block; margin-top:5px; color:#17191c!important; }
    .tkp-trend { display:flex; justify-content:space-between; gap:10px; padding:10px 0; border-bottom:1px solid var(--border,#eee); color:#202124!important; }
    .tkp-trend:last-child { border-bottom:0; }
    .tkp-trend b,.tkp-tag { color:#202124!important; font-weight:700; }
    .tkp-action { border:0; border-radius:10px; padding:9px 12px; background:#126b4b; color:white!important; font-weight:700; }
    .tkp-status { display:flex; justify-content:space-between; gap:12px; padding:9px 0; border-bottom:1px solid var(--border,#eee); font-size:13px; color:#30343a!important; }
    .tkp-status b { color:#202124!important; }
    .tkp-status span { color:#555b63!important; text-align:right; }
    .tkp-status:last-child { border-bottom:0; }
    .tkp-note { font-size:12px; line-height:1.5; color:#62676f!important; }
    @media (max-width:360px) {
      .tkp-grid { grid-template-columns:1fr; }
      .tkp-status { align-items:flex-start; flex-direction:column; gap:4px; }
      .tkp-status span { text-align:left; }
    }
  `;
  document.head.appendChild(style);
}

function ensureScreen() {
  const app = document.getElementById("app");
  const nav = document.getElementById("nav");
  if (!app || !nav) return false;
  if (!document.getElementById(SCREEN_ID)) {
    const section = document.createElement("section");
    section.id = SCREEN_ID;
    section.className = "screen";
    section.hidden = true;
    section.innerHTML = `
      <div class="tkp-head"><div><h2>TİKORA Studio</h2><div class="tkp-muted">Üretici araçları ve platform özellikleri</div></div><button class="tkp-action" id="tkp-refresh" type="button">Yenile</button></div>
      <div id="tkp-content"><p class="tkp-muted">Veriler yükleniyor…</p></div>`;
    app.appendChild(section);
  }
  if (!document.getElementById("tkp-nav")) {
    const button = document.createElement("button");
    button.id = "tkp-nav";
    button.type = "button";
    button.dataset.screen = SCREEN_ID;
    button.setAttribute("aria-label", "TİKORA Studio");
    button.innerHTML = '<span aria-hidden="true" style="font-weight:900;font-size:18px">✦</span>';
    nav.appendChild(button);
  }
  return true;
}

async function count(query) {
  const result = await query;
  if (result.error) throw result.error;
  return Number(result.count || 0);
}

async function loadCreatorStats(client, user) {
  const [postResult, followerCount] = await Promise.all([
    client.from("posts").select("id", { count:"exact", head:true }).eq("user_id", user.id),
    count(client.from("follows").select("follower_id", { count:"exact", head:true }).eq("following_id", user.id))
  ]);
  if (postResult.error) throw postResult.error;
  const postsResult = await client.from("posts").select("id").eq("user_id", user.id).limit(500);
  if (postsResult.error) throw postsResult.error;
  const ids = (postsResult.data || []).map(row => row.id);
  let likes = 0, comments = 0, views = 0;
  if (ids.length) {
    const results = await Promise.all([
      count(client.from("likes").select("id", { count:"exact", head:true }).in("post_id", ids)),
      count(client.from("comments").select("id", { count:"exact", head:true }).in("post_id", ids)),
      count(client.from("post_views").select("id", { count:"exact", head:true }).in("post_id", ids))
    ]);
    [likes, comments, views] = results;
  }
  return { posts:Number(postResult.count || 0), followers:followerCount, likes, comments, views };
}

async function loadTrends(client) {
  const tagsResult = await client.from("hashtags").select("id,name").order("created_at", { ascending:false }).limit(100);
  if (tagsResult.error) throw tagsResult.error;
  const tags = tagsResult.data || [];
  if (!tags.length) return [];
  const links = await client.from("post_hashtags").select("hashtag_id").in("hashtag_id", tags.map(tag => tag.id)).limit(5000);
  if (links.error) throw links.error;
  const totals = new Map();
  for (const row of links.data || []) totals.set(row.hashtag_id, (totals.get(row.hashtag_id) || 0) + 1);
  return tags.map(tag => ({ ...tag, uses:totals.get(tag.id) || 0 }))
    .sort((a,b) => b.uses - a.uses || a.name.localeCompare(b.name, "tr"))
    .slice(0,10);
}

function renderStats(stats) {
  const metrics = [
    ["Gönderi",stats.posts],["Takipçi",stats.followers],["Beğeni",stats.likes],
    ["Yorum",stats.comments],["Görüntülenme",stats.views]
  ];
  return '<div class="tkp-grid">' + metrics.map(([label,value]) =>
    '<div class="tkp-card"><div class="tkp-muted">'+label+'</div><span class="tkp-value">'+Number(value).toLocaleString("tr-TR")+'</span></div>'
  ).join("") + '</div>';
}

function renderTrends(tags) {
  if (!tags.length) return '<p class="tkp-muted">Henüz hashtag verisi bulunmuyor. Gönderilerde kullanılan etiketler burada sıralanacak.</p>';
  return tags.map((tag,index) =>
    '<div class="tkp-trend"><span><b>'+(index+1)+'.</b> <span class="tkp-tag">#'+esc(tag.name)+'</span></span><span class="tkp-muted">'+tag.uses+' gönderi</span></div>'
  ).join("");
}

async function refresh() {
  const runtime = activeRuntime;
  const target = document.getElementById("tkp-content");
  if (!runtime || !target) return;
  const button = document.getElementById("tkp-refresh");
  if (button) button.disabled = true;
  target.innerHTML = '<p class="tkp-muted">İstatistikler ve trendler yükleniyor…</p>';
  try {
    const [stats, trends] = await Promise.all([
      loadCreatorStats(runtime.client, runtime.user),
      loadTrends(runtime.client)
    ]);
    if (activeRuntime?.user?.id !== runtime.user.id) return;
    target.innerHTML =
      '<div class="tkp-card"><h3>İçerik üretici paneli</h3><p class="tkp-muted">Mevcut gönderi ve etkileşim kayıtlarından hesaplandı.</p></div>' +
      renderStats(stats) +
      '<div class="tkp-card"><h3>Hashtag ve trendler</h3>' + renderTrends(trends) + '</div>' +
      '<div class="tkp-card"><h3>Diğer geliştirmeler</h3>' +
      '<div class="tkp-status"><b>Topluluk ve gruplar</b><button class="tkp-action" type="button" data-open-groups>Toplulukları aç</button></div>' +
      '<div class="tkp-status"><b>Canlı yayın</b><span>Yayın sağlayıcısı gerekli</span></div>' +
      '<div class="tkp-status"><b>AI asistanı</b><span>Güvenli AI servis bağlantısı gerekli</span></div>' +
      '<div class="tkp-status"><b>TİKORA Market</b><span>Ürün kataloğu ve satıcı altyapısı gerekli</span></div>' +
      '<div class="tkp-status"><b>Video düzenleme</b><span>Medya işleme aşaması gerekli</span></div>' +
      '<div class="tkp-status"><b>Güvenlik ve moderasyon</b><span>Mevcut raporlama altyapısı korunuyor</span></div>' +
      '</div><p class="tkp-note">Bu panel mevcut kayıtları yalnızca okur. Hiçbir gönderi, mesaj, profil veya kullanıcı verisini değiştirmez.</p>';
  } catch (error) {
    console.warn("TİKORA Studio verileri yüklenemedi:", error);
    target.innerHTML = '<div class="tkp-card"><b>Veriler şu anda yüklenemedi.</b><p class="tkp-muted">'+esc(error?.message || "Bağlantıyı kontrol edip tekrar dene.")+'</p></div>';
  } finally {
    if (button) button.disabled = false;
  }
}

export function initPlatformFeatures(runtime) {
  if (!runtime?.client || !runtime?.user) return;
  activeRuntime = runtime;
  initCommunityGroups(runtime);
  addStyles();
  if (!ensureScreen()) return;
  if (!initialized) {
    initialized = true;
    document.addEventListener("click", event => {
      if (event.target.closest("#tkp-nav")) {
        event.preventDefault();
        document.querySelectorAll("#nav button").forEach(button => button.classList.toggle("active", button.id === "tkp-nav"));
        activeRuntime?.showScreen?.(SCREEN_ID);
        refresh();
      }
      if (event.target.closest("#tkp-refresh")) refresh();
    });
  }
}
