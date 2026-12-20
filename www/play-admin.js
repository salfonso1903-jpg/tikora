const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[ch]));

const label = value => ({
  video: "Video", shorts: "Shorts", movie: "Film", series: "Dizi", cartoon: "Çizgi film",
  music: "Müzik", music_video: "Müzik videosu", podcast: "Podcast", trailer: "Fragman",
  documentary: "Belgesel", sports: "Spor", gaming: "Oyun", education: "Eğitim", other: "Diğer"
}[value] || value || "Belirtilmemiş");

export function initTikoraPlayAdmin(client, options = {}) {
  const root = document.getElementById("tikoraPlayAdminPanel");
  const getUser = () => options.getUser?.() || null;
  let busy = false;

  async function checkAccess() {
    const user = getUser();
    if (!user?.id) return false;
    const { data, error } = await client.rpc("tikora_is_admin");
    return !error && data === true;
  }

  function mediaMarkup(post) {
    if (!post?.media_url) return "";
    if (post.media_type === "audio") {
      return '<audio controls preload="metadata" src="' + esc(post.media_url) + '"></audio>';
    }
    if (post.media_type === "video") {
      return '<video controls playsinline preload="metadata" src="' + esc(post.media_url) + '"></video>';
    }
    return '<a class="playAdminEvidenceLink" href="' + esc(post.media_url) + '" target="_blank" rel="noopener noreferrer">Medya dosyasını aç</a>';
  }

  function rightsCard(row, post, profile) {
    const creator = profile?.username ? "@" + profile.username : "Kullanıcı";
    const flags = Array.isArray(row.auto_flags) ? row.auto_flags : [];
    return '<article class="playAdminCard">' +
      '<div class="playAdminCardTop"><span class="playAdminBadge">Yönetici incelemesi</span><small>' + esc(new Date(row.created_at).toLocaleString("tr-TR")) + '</small></div>' +
      '<h3>' + esc(post?.caption || "Başlıksız içerik") + '</h3>' +
      '<p class="playAdminMeta">' + esc(label(row.content_kind)) + ' · ' + esc(creator) + ' · Hak dayanağı: ' + esc(row.rights_basis) + '</p>' +
      mediaMarkup(post) +
      (row.attribution ? '<p><b>Eser sahibi:</b> ' + esc(row.attribution) + '</p>' : '') +
      (row.rights_details ? '<p><b>İzin/kaynak:</b> ' + esc(row.rights_details) + '</p>' : '') +
      (row.license_url ? '<p><a class="playAdminEvidenceLink" href="' + esc(row.license_url) + '" target="_blank" rel="noopener noreferrer">Lisans bağlantısını incele ↗</a></p>' : '') +
      (row.evidence_signed_url ? '<p><a class="playAdminEvidenceLink" href="' + esc(row.evidence_signed_url) + '" target="_blank" rel="noopener noreferrer">Yüklenen özel lisans belgesini aç ↗</a></p>' : '') +
      '<div class="playAdminScanGrid"><span>Müzik parmak izi: <b>' + esc(row.fingerprint_status || "not_started") + '</b></span><span>Video eser eşleşmesi: <b>' + esc(row.video_fingerprint_status || "unavailable") + '</b></span><span>Görüntü güvenliği: <b>' + esc(row.visual_safety_status || "not_started") + '</b></span><span>Ses güvenliği: <b>' + esc(row.audio_safety_status || "not_started") + '</b></span><span>Metin/OCR: <b>' + esc(row.text_safety_status || "not_started") + '</b></span></div>' +
      (row.scan_error ? '<p class="playAdminReason">' + esc(row.scan_error) + '</p>' : '') +
      (row.review_reason ? '<p class="playAdminReason">' + esc(row.review_reason) + '</p>' : '') +
      (flags.length ? '<div class="playAdminFlags"><b>Otomatik işaretler:</b> ' + flags.map(esc).join(" · ") + '</div>' : '') +
      '<div class="playAdminActions"><button type="button" data-scan-refresh="' + esc(row.post_id) + '">Tarama sonucunu yenile</button><button type="button" data-right-action="approve" data-right-id="' + esc(row.id) + '" data-post-id="' + esc(row.post_id) + '">Belgeyi inceleyip onayla</button><button type="button" class="playAdminDanger" data-right-action="remove" data-right-id="' + esc(row.id) + '" data-post-id="' + esc(row.post_id) + '">Reddet / sil</button></div>' +
      '</article>';
  }

  function reportCard(report, post, profile) {
    const reporter = profile?.username ? "@" + profile.username : "Kullanıcı";
    return '<article class="playAdminCard">' +
      '<div class="playAdminCardTop"><span class="playAdminBadge playAdminBadgeReport">' + esc(report.report_type || "general") + '</span><small>' + esc(new Date(report.created_at).toLocaleString("tr-TR")) + '</small></div>' +
      '<h3>' + esc(report.reason || "İçerik bildirimi") + '</h3>' +
      '<p class="playAdminMeta">Bildiren: ' + esc(reporter) + ' · Durum: ' + esc(report.status || "pending") + '</p>' +
      (report.claimant_email ? '<p><b>İletişim:</b> ' + esc(report.claimant_email) + '</p>' : '') +
      (report.work_title ? '<p><b>Hak iddia edilen eser:</b> ' + esc(report.work_title) + '</p>' : '') +
      (report.details ? '<p>' + esc(report.details) + '</p>' : '') +
      (report.evidence_url ? '<p><a class="playAdminEvidenceLink" href="' + esc(report.evidence_url) + '" target="_blank" rel="noopener noreferrer">Kanıt bağlantısını aç ↗</a></p>' : '') +
      (post ? '<p><b>İlgili gönderi:</b> ' + esc(post.caption || post.id) + '</p>' + mediaMarkup(post) : '') +
      '<div class="playAdminActions"><button type="button" data-report-action="resolve" data-report-id="' + esc(report.id) + '">İncelendi / çözüldü</button><button type="button" class="playAdminDanger" data-report-action="dismiss" data-report-id="' + esc(report.id) + '">Geçersiz bildirimi kapat</button></div>' +
      '</article>';
  }

  async function load() {
    if (!root || busy) return;
    busy = true;
    root.innerHTML = '<p class="playAdminLoading">Yönetici yetkisi ve inceleme kuyruğu kontrol ediliyor…</p>';
    try {
      if (!(await checkAccess())) {
        root.innerHTML = '<div class="playAdminEmpty"><b>Bu alana erişim iznin yok.</b><p>Yalnızca yetkili TIKORA yöneticileri inceleme yapabilir.</p><button type="button" id="playAdminBack">Profile dön</button></div>';
        return;
      }
      const [rightsResult, reportsResult] = await Promise.all([
        client.from("tikora_play_rights").select("*").eq("status", "under_review").order("created_at", { ascending: true }).limit(100),
        client.from("reports").select("*").order("created_at", { ascending: false }).limit(100)
      ]);
      if (rightsResult.error) throw rightsResult.error;
      if (reportsResult.error) throw reportsResult.error;

      const rights = rightsResult.data || [];
      await Promise.all(rights.filter(row => row.evidence_storage_path).map(async row => {
        const signed = await client.storage.from("tikora-rights-evidence").createSignedUrl(row.evidence_storage_path, 600);
        if (!signed.error) row.evidence_signed_url = signed.data?.signedUrl || null;
      }));
      const reports = (reportsResult.data || []).filter(r => !["resolved", "dismissed"].includes(String(r.status || "").toLowerCase()));
      const postIds = [...new Set([...rights.map(r => r.post_id), ...reports.map(r => r.post_id).filter(Boolean)])];
      const userIds = [...new Set([...rights.map(r => r.uploader_id), ...reports.map(r => r.reporter_id)].filter(Boolean))];
      const [postsResult, profilesResult] = await Promise.all([
        postIds.length ? client.from("posts").select("id,user_id,caption,media_url,media_type,created_at").in("id", postIds) : Promise.resolve({ data: [], error: null }),
        userIds.length ? client.from("profiles").select("id,username").in("id", userIds) : Promise.resolve({ data: [], error: null })
      ]);
      if (postsResult.error) throw postsResult.error;
      if (profilesResult.error) throw profilesResult.error;
      const posts = new Map((postsResult.data || []).map(p => [String(p.id), p]));
      await Promise.all([...posts.values()].map(async post => {
        const prefix = "storage://tikora-play-quarantine/";
        if (typeof post.media_url === "string" && post.media_url.startsWith(prefix)) {
          const path = post.media_url.slice(prefix.length);
          const signed = await client.storage.from("tikora-play-quarantine").createSignedUrl(path, 600);
          if (!signed.error) post.media_url = signed.data?.signedUrl || null;
        }
      }));
      const profiles = new Map((profilesResult.data || []).map(p => [String(p.id), p]));

      root.innerHTML =
        '<div class="playAdminHeader"><div><span class="playAdminEyebrow">TIKORA PLAY · GÜVEN & HAKLAR</span><h2>İnceleme merkezi</h2><p>Şüpheli yüklemeleri ve kullanıcı bildirimlerini buradan değerlendir.</p></div><div class="playAdminToolbar"><button type="button" id="playAdminRefresh">Yenile</button><button type="button" class="secondary" id="playAdminBack">Geri</button></div></div>' +
        '<div class="playAdminStats"><div><b>' + rights.length + '</b><span>İnceleme bekleyen içerik</span></div><div><b>' + reports.length + '</b><span>Açık bildirim</span></div></div>' +
        '<div class="playAdminNotice"><b>Gerçek sağlayıcı taraması:</b> ACRCloud müzik parmak izi ve Hive görüntü/ses/metin sonuçları ayrı ayrı listelenir. Sağlayıcı anahtarları ayarlı değilse veya tarama sonuçlanmadıysa içerik gizli kalır. Bir eşleşme tek başına kesin telif ihlali kanıtı değildir.</div>' +
        '<h3>Şüpheli / lisans doğrulaması bekleyen yüklemeler</h3>' +
        (rights.length ? rights.map(r => rightsCard(r, posts.get(String(r.post_id)), profiles.get(String(r.uploader_id)))).join("") : '<div class="playAdminEmpty">Bekleyen içerik yok.</div>') +
        '<h3>Kullanıcı şikâyetleri ve telif bildirimleri</h3>' +
        (reports.length ? reports.map(r => reportCard(r, posts.get(String(r.post_id)), profiles.get(String(r.reporter_id)))).join("") : '<div class="playAdminEmpty">Açık bildirim yok.</div>');
    } catch (error) {
      root.innerHTML = '<div class="playAdminError"><b>İnceleme kuyruğu yüklenemedi.</b><p>' + esc(error?.message || error) + '</p><button type="button" id="playAdminRefresh">Yeniden dene</button></div>';
    } finally {
      busy = false;
    }
  }

  async function decideRight(id, decision) {
    const user = getUser();
    if (!user?.id || !(await checkAccess())) throw new Error("Yönetici yetkisi doğrulanamadı.");
    const note = window.prompt(decision === "approve" ? "Yayın hakkı belgesini/itirazı incelediğini doğrula. Onay notu:" : "Reddetme/kaldırma gerekçesi:", "");
    if (note === null) return;
    const postId = document.querySelector('[data-right-id="' + CSS.escape(id) + '"]')?.getAttribute("data-post-id");
    if (!postId) throw new Error("İçerik kimliği bulunamadı.");
    const { data, error } = await client.functions.invoke("tikora-play-scan", {
      body: { action: decision === "approve" ? "approve" : "reject", post_id: postId, reason: note.trim() }
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    await load();
  }

  async function decideReport(id, decision) {
    const user = getUser();
    if (!user?.id || !(await checkAccess())) throw new Error("Yönetici yetkisi doğrulanamadı.");
    const note = window.prompt("İnceleme notu (isteğe bağlı):", "") || "";
    const status = decision === "resolve" ? "resolved" : "dismissed";
    const { error } = await client.from("reports").update({
      status,
      resolution: note || (decision === "resolve" ? "İncelendi." : "Geçersiz bildirim olarak kapatıldı."),
      reviewed_at: new Date().toISOString(),
      reviewed_by: user.id
    }).eq("id", id);
    if (error) throw error;
    await load();
  }

  if (root) {
    root.addEventListener("click", async event => {
      const back = event.target.closest("#playAdminBack");
      if (back) { options.onBack?.(); return; }
      if (event.target.closest("#playAdminRefresh")) { await load(); return; }
      const rightAction = event.target.closest("[data-right-action]");
      const reportAction = event.target.closest("[data-report-action]");
      const scanRefresh = event.target.closest("[data-scan-refresh]");
      try {
        if (scanRefresh) {
          const { data, error } = await client.functions.invoke("tikora-play-scan", { body: { action: "refresh", post_id: scanRefresh.dataset.scanRefresh } });
          if (error) throw error;
          if (data?.error) throw new Error(data.error);
          await load();
          return;
        }
        if (rightAction) await decideRight(rightAction.dataset.rightId, rightAction.dataset.rightAction);
        else if (reportAction) await decideReport(reportAction.dataset.reportId, reportAction.dataset.reportAction);
      } catch (error) {
        window.alert("İşlem tamamlanamadı: " + (error?.message || error));
      }
    });
  }

  return { checkAccess, load };
}
