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
  let providerHealth = null;

  async function checkAccess() {
    const user = getUser();
    if (!user?.id) return false;
    const { data, error } = await client.rpc("tikora_is_admin");
    return !error && data === true;
  }

  function mediaMarkup(post) {
    if (!post?.media_url) return "";
    if (post.media_type === "audio") {
      return '<audio controls preload="metadata" src="' + esc(post.preview_media_url || post.media_url) + '"></audio>';
    }
    if (post.media_type === "video") {
      return '<video controls playsinline preload="metadata" src="' + esc(post.preview_media_url || post.media_url) + '"></video>';
    }
    return '<a class="playAdminEvidenceLink" href="' + esc(post.media_url) + '" target="_blank" rel="noopener noreferrer">Medya dosyasını aç</a>';
  }

  function rightsCard(row, post, profile) {
    const creator = profile?.username ? "@" + profile.username : "Kullanıcı";
    const flags = Array.isArray(row.auto_flags) ? row.auto_flags : [];
    const providerStates = row.moderation_providers && typeof row.moderation_providers === "object" ? row.moderation_providers : {};
    const providerHtml = Object.entries(providerStates).map(([name, state]) =>
      '<span class="playAdminProvider"><b>' + esc(name === "hive" ? "Hive görsel" : name === "acrcloud" ? "ACRCloud ses" : name) + ':</b> ' + esc(state?.status || "bekliyor") + '</span>'
    ).join("");
    const findings = Array.isArray(row.moderation_findings) ? row.moderation_findings : [];
    const findingsHtml = findings.length
      ? '<div class="playAdminFlags"><b>Tarama bulguları:</b> ' + findings.map(item => esc([item.label || item.title || "Eşleşme", item.artist || "", item.score != null ? "skor " + item.score : "", item.offset_seconds != null ? "saniye " + item.offset_seconds : ""].filter(Boolean).join(" · "))).join("<br>") + '</div>'
      : "";
    return '<article class="playAdminCard">' +
      '<div class="playAdminCardTop"><span class="playAdminBadge">Yönetici incelemesi</span><small>' + esc(new Date(row.created_at).toLocaleString("tr-TR")) + '</small></div>' +
      '<h3>' + esc(post?.caption || "Başlıksız içerik") + '</h3>' +
      '<p class="playAdminMeta">' + esc(label(row.content_kind)) + ' · ' + esc(creator) + ' · Hak dayanağı: ' + esc(row.rights_basis) + '</p>' +
      '<p class="playAdminMeta">Otomatik kontrol durumu: ' + esc(row.moderation_status || "henüz taranmadı") + '</p>' +
      (providerHtml ? '<div class="playAdminProviders">' + providerHtml + '</div>' : '') + findingsHtml +
      mediaMarkup(post) +
      (row.attribution ? '<p><b>Eser sahibi:</b> ' + esc(row.attribution) + '</p>' : '') +
      (row.rights_details ? '<p><b>İzin/kaynak:</b> ' + esc(row.rights_details) + '</p>' : '') +
      (row.license_url ? '<p><a class="playAdminEvidenceLink" href="' + esc(row.license_url) + '" target="_blank" rel="noopener noreferrer">Lisans bağlantısını incele ↗</a></p>' : '') +
      (row.evidence_signed_url ? '<p><a class="playAdminEvidenceLink" href="' + esc(row.evidence_signed_url) + '" target="_blank" rel="noopener noreferrer">Yüklenen özel lisans belgesini aç ↗</a></p>' : '') +
      (row.review_reason ? '<p class="playAdminReason">' + esc(row.review_reason) + '</p>' : '') +
      (flags.length ? '<div class="playAdminFlags"><b>Otomatik işaretler:</b> ' + flags.map(esc).join(" · ") + '</div>' : '') +
      '<div class="playAdminActions"><button type="button" data-right-action="approve" data-right-id="' + esc(row.id) + '">Onayla ve yayınla</button><button type="button" class="playAdminDanger" data-right-action="remove" data-right-id="' + esc(row.id) + '">Reddet / yayından kaldır</button></div>' +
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
      const providerCheck = await client.functions.invoke("tikora-play-scan", { body: { action: "status" } });
      providerHealth = providerCheck.error ? { error: providerCheck.error.message } : providerCheck.data?.providers || null;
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
      await Promise.all([...posts.values()].filter(post => String(post.media_url || "").startsWith("quarantine://")).map(async post => {
        const objectPath = String(post.media_url).slice("quarantine://".length);
        const signed = await client.storage.from("tikora-play-quarantine").createSignedUrl(objectPath, 600);
        if (!signed.error) post.preview_media_url = signed.data?.signedUrl || null;
      }));
      const profiles = new Map((profilesResult.data || []).map(p => [String(p.id), p]));

      root.innerHTML =
        '<div class="playAdminHeader"><div><span class="playAdminEyebrow">TIKORA PLAY · GÜVEN & HAKLAR</span><h2>İnceleme merkezi</h2><p>Şüpheli yüklemeleri ve kullanıcı bildirimlerini buradan değerlendir.</p></div><div class="playAdminToolbar"><button type="button" id="playAdminRefresh">Yenile</button><button type="button" id="playAdminScanRefresh">Dış tarama sonuçlarını kontrol et</button><button type="button" class="secondary" id="playAdminBack">Geri</button></div></div>' +
        '<div class="playAdminStats"><div><b>' + rights.length + '</b><span>İnceleme bekleyen içerik</span></div><div><b>' + reports.length + '</b><span>Açık bildirim</span></div></div>' +
        '<div class="playAdminNotice"><b>Gerçek tarama sağlayıcılarının bağlantı durumu:</b> ' +
        (providerHealth?.error ? 'Durum sorgulanamadı: ' + esc(providerHealth.error) :
          providerHealth ? 'Hive: ' + (providerHealth.hive?.configured ? 'API anahtarı tanımlı' : 'API anahtarı eksik') + ' · Modeller: ' + esc((providerHealth.hive?.models || []).join(', ')) + ' · ACRCloud: ' + (providerHealth.acrcloud?.configured ? 'API anahtarı ve konteyner tanımlı' : 'API anahtarı veya konteyner eksik') + ' · Video ses parmak izi: ' + (providerHealth.video_audio_fingerprint?.configured ? 'etkin' : 'etkin değil') :
          'Sağlayıcı durumu henüz alınamadı.') +
        '<p>Hive görsel kare, ses ve konuşma moderasyonu yapabilir; belgelenmiş konuşma dilleri arasında Türkçe yoktur. ACRCloud ses dosyalarını lisanslı referans kataloğuyla eşleştirir. Video içindeki müziğin ACRCloud ile eşleştirilmesi için ayrıca ses çıkarma işçisi gerekir. Film/dizi görüntülerine ait küresel hak kataloğu bağlı değildir. Temiz tarama sonucu telif hakkı kanıtı değildir; tüm içerikler yönetici hak incelemesi bitene kadar bekler.</p></div>' +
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
    const lookup = await client.from("tikora_play_rights").select("*").eq("id", id).eq("status", "under_review").maybeSingle();
    if (lookup.error) throw lookup.error;
    const row = lookup.data;
    if (!row) throw new Error("Kayıt artık incelemede değil. Listeyi yenile.");
    const note = window.prompt(decision === "approve" ? "Hak sahipliği kontrol notu (en az 12 karakter):" : "Reddetme/kaldırma gerekçesi (en az 12 karakter):", "") || "";
    if (note.trim().length < 12) throw new Error("En az 12 karakterlik inceleme notu gerekli.");
    if (decision === "approve") {
      const basis = String(row.rights_basis || "");
      const details = String(row.rights_details || "").trim();
      const license = String(row.license_url || "").trim();
      const evidence = String(row.evidence_storage_path || "").trim();
      if (note.trim().length < 12) throw new Error("Yayın onayı için en az 12 karakterlik inceleme notu yazılmalı.");
      if (["authorized", "creative_commons", "public_domain"].includes(basis) && !details) {
        throw new Error("Üçüncü taraf içerikte hak sahibi ve lisans/kamu malı açıklaması olmadan yayın onayı verilemez.");
      }
      if (basis === "authorized" && !evidence) {
        throw new Error("İzinli içerik için yazılı izin belgesi yüklenmeden yayın onayı verilemez.");
      }
      if (basis === "creative_commons" && !license) {
        throw new Error("Creative Commons içeriğinde tam lisans bağlantısı olmadan yayın onayı verilemez.");
      }
      if (basis === "public_domain" && !license) {
        throw new Error("Kamu malı iddiası için ülke/eser bilgisi içeren doğrulanabilir kaynak bağlantısı olmadan onay verilemez.");
      }
      const providers = row.moderation_providers && typeof row.moderation_providers === "object" ? row.moderation_providers : {};
      const matched = Object.entries(providers).some(([name, state]) =>
        (name === "acrcloud" || name === "audio_fingerprint") && ["matched", "flagged"].includes(String(state?.status || ""))
      );
      if (matched && (!evidence || note.trim().length < 30)) {
        throw new Error("Ses eşleşmesi var. Hak sahibinden yazılı izin belgesi ve en az 30 karakterlik gerekçeli inceleme notu olmadan onay verilemez.");
      }
      const flags = Array.isArray(row.auto_flags) ? row.auto_flags : [];
      if (flags.includes("third_party_rights_require_human_verification") && basis === "original" && note.trim().length < 30) {
        throw new Error("Üçüncü taraf hak riski işaretlenmiş. Orijinal eser sahipliğini doğrulayan ayrıntılı inceleme notu gerekli.");
      }
    }
    const { data, error } = await client.functions.invoke("tikora-play-scan", {
      body: { action: decision, post_id: row.post_id, review_note: note.trim() }
    });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.error || "Telif incelemesi tamamlanamadı.");
    await load();
  }

  async function decideReport(id, decision) {
    const user = getUser();
    if (!user?.id || !(await checkAccess())) throw new Error("Yönetici yetkisi doğrulanamadı.");
    const note = window.prompt("İnceleme notu (en az 12 karakter):", "") || "";
    if (note.trim().length < 12) throw new Error("En az 12 karakterlik inceleme notu gerekli.");
    const reportLookup = await client.from("reports").select("id,post_id,report_type").eq("id", id).maybeSingle();
    if (reportLookup.error) throw reportLookup.error;
    const report = reportLookup.data;
    if (!report) throw new Error("Bildirim bulunamadı.");
    if (decision === "dismiss" && report.report_type === "copyright" && report.post_id) {
      const rightsCheck = await client.from("tikora_play_rights").select("post_id").eq("post_id", report.post_id).maybeSingle();
      if (rightsCheck.error) throw rightsCheck.error;
      if (rightsCheck.data) {
        const restored = await client.functions.invoke("tikora-play-scan", {
          body: { action: "restore-report", post_id: report.post_id, report_id: id, review_note: note.trim() }
        });
        if (restored.error) throw restored.error;
        if (!restored.data?.ok) throw new Error(restored.data?.error || "İçerik güvenli biçimde geri yüklenemedi.");
        await load();
        return;
      }
    }
    const status = decision === "resolve" ? "resolved" : "dismissed";
    const { error } = await client.from("reports").update({
      status,
      resolution: note,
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
      if (event.target.closest("#playAdminScanRefresh")) {
        const scanButton = event.target.closest("#playAdminScanRefresh");
        scanButton.disabled = true;
        scanButton.textContent = "Tarama sonuçları sorgulanıyor…";
        try {
          const pending = await client.from("tikora_play_rights").select("post_id").eq("status", "under_review").limit(100);
          if (pending.error) throw pending.error;
          const outcomes = await Promise.all((pending.data || []).map(row =>
            client.functions.invoke("tikora-play-scan", { body: { post_id: row.post_id, action: "refresh" } })
          ));
          const failed = outcomes.filter(result => result.error);
          if (failed.length) window.alert(failed.length + " içeriğin tarama sonucu alınamadı; inceleme kuyruğunda kaldı.");
          await load();
        } catch (error) {
          window.alert("Dış tarama sonuçları alınamadı: " + (error?.message || error));
          scanButton.disabled = false;
          scanButton.textContent = "Dış tarama sonuçlarını kontrol et";
        }
        return;
      }
      const rightAction = event.target.closest("[data-right-action]");
      const reportAction = event.target.closest("[data-report-action]");
      try {
        if (rightAction) await decideRight(rightAction.dataset.rightId, rightAction.dataset.rightAction);
        else if (reportAction) await decideReport(reportAction.dataset.reportId, reportAction.dataset.reportAction);
      } catch (error) {
        window.alert("İşlem tamamlanamadı: " + (error?.message || error));
      }
    });
  }

  return { checkAccess, load };
}
