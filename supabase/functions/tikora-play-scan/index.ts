import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function collectVisualFindings(value: unknown, output: Array<{ label: string; score: number; time?: string }> = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectVisualFindings(item, output);
  } else if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    if (typeof row.class === "string" && typeof row.score === "number") {
      const label = row.class.toLowerCase();
      const riskTerms = [
        "general_nsfw", "porn", "nudity", "sexual", "very_bloody", "human_corpse",
        "hanging", "yes_self_harm", "yes_fight", "yes_animal_abuse", "hate",
        "drug", "child", "abuse", "gore", "violent", "bullying", "harassment",
        "self_harm", "suicide", "weapon", "gun", "alcohol", "tobacco", "extremism",
      ];
      if (riskTerms.some(term => label.includes(term)) && row.score >= 0.90) {
        output.push({
          label: row.class,
          score: row.score,
          time: typeof row.time === "string" ? row.time : undefined,
        });
      }
    }
    for (const [key, child] of Object.entries(row)) {
      if (key !== "class" && key !== "score") collectVisualFindings(child, output);
    }
  }
  return output;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = req.headers.get("Authorization") || "";
  if (!url || !anonKey || !serviceKey) return json({ error: "Moderasyon servisi yapılandırması eksik." }, 503);
  if (!authorization.startsWith("Bearer ")) return json({ error: "Giriş yapmalısın." }, 401);

  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return json({ error: "Oturum doğrulanamadı." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const body = await req.json();
    const action = ["refresh", "status", "approve", "remove", "quarantine-report", "restore-report"].includes(String(body?.action)) ? String(body.action) : "scan";
    if (action === "status") {
      const { data: adminUser } = await admin.from("tikora_admins").select("user_id").eq("user_id", user.id).maybeSingle();
      if (!adminUser) return json({ error: "Yalnızca TIKORA yöneticileri sağlayıcı durumunu görebilir." }, 403);
      const hiveKey = !!(Deno.env.get("HIVE_VISUAL_API_KEY") || Deno.env.get("HIVE_API_KEY"));
      const hiveModels = (Deno.env.get("HIVE_MODELS") || Deno.env.get("HIVE_VISUAL_MODELS") || "visual,audio,text,ocr").split(",").map(x => x.trim()).filter(Boolean);
      const acrToken = !!Deno.env.get("ACRCLOUD_API_TOKEN");
      const acrContainer = !!Deno.env.get("ACRCLOUD_FS_CONTAINER_ID");
      return json({
        ok: true,
        providers: {
          hive: { configured: hiveKey, models: hiveModels, video: hiveKey && hiveModels.includes("visual"), video_audio_safety: hiveKey && hiveModels.includes("audio"), speech_safety: hiveKey && hiveModels.includes("text"), ocr: hiveKey && hiveModels.includes("ocr") },
          acrcloud: { configured: acrToken && acrContainer, token_configured: acrToken, container_configured: acrContainer, audio_fingerprint: acrToken && acrContainer },
          video_audio_fingerprint: { configured: false, reason: "MP4 audio extraction worker is not deployed; do not treat video audio as fingerprint-scanned." },
        },
        language_note: "Hive speech moderation documented languages currently exclude Turkish; do not rely on it as Turkish speech safety coverage."
      });
    }
    const postId = typeof body?.post_id === "string" ? body.post_id : "";
    if (!postId) return json({ error: "post_id gerekli." }, 400);

    const { data: rights, error: rightsError } = await admin
      .from("tikora_play_rights")
      .select("*")
      .eq("post_id", postId)
      .maybeSingle();
    if (rightsError) return json({ error: "İçerik telif kaydı okunamadı." }, 500);
    if (!rights) {
      if (action === "quarantine-report") return json({ ok: true, action: "quarantine-report", status: "not_tikora_play_content" });
      return json({ error: "İçerik telif kaydı bulunamadı." }, 404);
    }

    const { data: post, error: postError } = await admin
      .from("posts")
      .select("id,user_id,media_url,media_type")
      .eq("id", postId)
      .maybeSingle();
    if (postError || !post) return json({ error: "İçerik bulunamadı." }, 404);
    let scanMediaUrl = String(post.media_url || "");
    if (scanMediaUrl.startsWith("quarantine://")) {
      const quarantinePath = scanMediaUrl.slice("quarantine://".length);
      const signed = await admin.storage.from("tikora-play-quarantine").createSignedUrl(quarantinePath, 1800);
      if (signed.error || !signed.data?.signedUrl) {
        return json({ error: "Karantinadaki medya için güvenli tarama bağlantısı oluşturulamadı." }, 503);
      }
      scanMediaUrl = signed.data.signedUrl;
    }

    const { data: adminUser } = await admin
      .from("tikora_admins")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    const isUploader = rights.uploader_id === user.id;
    const isAdmin = !!adminUser;

    if (action === "quarantine-report") {
      const reportId = typeof body?.report_id === "string" ? body.report_id : "";
      if (!reportId) return json({ error: "report_id gerekli." }, 400);
      const { data: report, error: reportError } = await admin.from("reports").select("*")
        .eq("id", reportId).eq("reporter_id", user.id).eq("post_id", postId).maybeSingle();
      if (reportError || !report || report.report_type !== "copyright") {
        return json({ error: "Telif bildirimi doğrulanamadı." }, 403);
      }
      if (rights.status === "removed") return json({ ok: true, action: "quarantine-report", status: "removed" });
      const rawUrl = String(post.media_url || "");
      if (rawUrl.startsWith("quarantine://")) {
        return json({ ok: true, action: "quarantine-report", status: "already_quarantined" });
      }
      const prefix = "/storage/v1/object/public/tikora-play-media/";
      let objectPath = "";
      try {
        const parsed = new URL(rawUrl);
        const at = parsed.pathname.indexOf(prefix);
        if (at >= 0) objectPath = decodeURIComponent(parsed.pathname.slice(at + prefix.length));
      } catch { /* Invalid or non-Supabase URL stays quarantined in the database. */ }
      if (!objectPath || objectPath.split("/")[0] !== rights.uploader_id || objectPath.split("/").some(part => part === "..")) {
        return json({ error: "İlgili dosyanın güvenli kopyası bulunamadı; içerik veritabanında incelemeye kapatıldı." }, 409);
      }
      const copied = await (admin.storage.from("tikora-play-media") as any).copy(objectPath, objectPath, { destinationBucket: "tikora-play-quarantine" });
      if (copied.error) return json({ error: "Bildirilen dosya özel alana taşınamadı; manuel müdahale gerekiyor." }, 502);
      const changed = await admin.from("posts").update({ media_url: "quarantine://" + objectPath }).eq("id", postId);
      if (changed.error) {
        await admin.storage.from("tikora-play-quarantine").remove([objectPath]);
        return json({ error: "Dosya karantina kaydı tamamlanamadı." }, 500);
      }
      const removedPublic = await admin.storage.from("tikora-play-media").remove([objectPath]);
      if (removedPublic.error) {
        console.error("Public copy cleanup after copyright report failed:", removedPublic.error.message);
        return json({ ok: true, action: "quarantine-report", status: "database_quarantined_public_cleanup_pending" });
      }
      return json({ ok: true, action: "quarantine-report", status: "quarantined" });
    }

    if (action === "restore-report") {
      if (!isAdmin) return json({ error: "Yalnızca yönetici karantina kararını geri alabilir." }, 403);
      const reportId = typeof body?.report_id === "string" ? body.report_id : "";
      const note = typeof body?.review_note === "string" ? body.review_note.trim() : "";
      if (!reportId || note.length < 12) return json({ error: "Bildirim ve en az 12 karakterlik karar notu gerekli." }, 400);
      const { data: report, error: reportError } = await admin.from("reports").select("*")
        .eq("id", reportId).eq("post_id", postId).maybeSingle();
      if (reportError || !report) return json({ error: "Bildirim bulunamadı." }, 404);
      const { count: otherOpen } = await admin.from("reports").select("id", { count: "exact", head: true })
        .eq("post_id", postId).in("report_type", ["copyright", "child_safety", "sexual_content", "violence_hate", "illegal_activity"])
        .not("status", "in", '("resolved","dismissed")').neq("id", reportId);
      if ((otherOpen || 0) > 0) return json({ error: "Aynı içerik hakkında başka açık telif/güvenlik bildirimi var. İçerik karantinadan çıkarılmadı." }, 409);
      const rawUrl = String(post.media_url || "");
      if (!rawUrl.startsWith("quarantine://")) return json({ error: "İçerik özel karantina alanında değil." }, 409);
      const objectPath = rawUrl.slice("quarantine://".length);
      if (!objectPath || objectPath.split("/")[0] !== rights.uploader_id || objectPath.split("/").some(part => part === "..")) {
        return json({ error: "Karantina dosyasının sahibi/yolu doğrulanamadı." }, 400);
      }
      const copied = await (admin.storage.from("tikora-play-quarantine") as any).copy(objectPath, objectPath, { destinationBucket: "tikora-play-media" });
      if (copied.error) return json({ error: "Dosya tekrar yayın alanına aktarılamadı." }, 502);
      const publicUrl = admin.storage.from("tikora-play-media").getPublicUrl(objectPath).data.publicUrl;
      const postUpdate = await admin.from("posts").update({ media_url: publicUrl }).eq("id", postId);
      if (postUpdate.error) {
        await admin.storage.from("tikora-play-media").remove([objectPath]);
        return json({ error: "İçerik bağlantısı geri yüklenemedi." }, 500);
      }
      const rightsUpdate = await admin.from("tikora_play_rights").update({
        status: "active",
        auto_flags: (Array.isArray(rights.auto_flags) ? rights.auto_flags : []).filter((flag: string) => !String(flag).startsWith("user_report:")),
        review_reason: note,
        reviewed_at: new Date().toISOString(),
        reviewed_by: user.id
      }).eq("id", rights.id).eq("status", "under_review");
      if (rightsUpdate.error) {
        await admin.from("posts").update({ media_url: rawUrl }).eq("id", postId);
        await admin.storage.from("tikora-play-media").remove([objectPath]);
        return json({ error: "Karantina kararı geri alınamadı; içerik özel alanda kaldı." }, 500);
      }
      const reportUpdate = await admin.from("reports").update({
        status: "dismissed", resolution: note, reviewed_at: new Date().toISOString(), reviewed_by: user.id
      }).eq("id", reportId);
      if (reportUpdate.error) return json({ error: "İçerik geri yüklendi ancak bildirim durumu kaydedilemedi." }, 500);
      await admin.storage.from("tikora-play-quarantine").remove([objectPath]);
      return json({ ok: true, action: "restore-report", status: "active" });
    }

    if (!isUploader && !isAdmin) return json({ error: "Bu içerik için tarama yetkin yok." }, 403);

    if (action === "approve" || action === "remove") {
      if (!isAdmin) return json({ error: "Yayın kararı yalnızca yetkili moderatör tarafından verilebilir." }, 403);
      if (rights.status !== "under_review") return json({ error: "İçerik artık inceleme kuyruğunda değil." }, 409);
      const note = typeof body?.review_note === "string" ? body.review_note.trim() : "";
      if (note.length < 12) return json({ error: "En az 12 karakterlik gerekçeli inceleme notu gerekli." }, 400);
      const rawUrl = String(post.media_url || "");
      const quarantinePrefix = "quarantine://";
      if (!rawUrl.startsWith(quarantinePrefix)) {
        return json({ error: "İçerik özel karantina alanında değil. Güvenli yayınlama doğrulanamadı." }, 409);
      }
      const objectPath = rawUrl.slice(quarantinePrefix.length);
      if (!objectPath || objectPath.startsWith("/") || objectPath.split("/")[0] !== rights.uploader_id || objectPath.split("/").some(part => part === "..")) {
        return json({ error: "Karantina dosyasının sahibi/yolu doğrulanamadı." }, 400);
      }

      if (action === "remove") {
        const removed = await admin.from("tikora_play_rights").update({
          status: "removed",
          review_reason: note,
          reviewed_at: new Date().toISOString(),
          reviewed_by: user.id
        }).eq("id", rights.id).eq("status", "under_review");
        if (removed.error) return json({ error: "İçerik reddedilemedi." }, 500);
        await admin.storage.from("tikora-play-quarantine").remove([objectPath]);
        return json({ ok: true, action: "remove", status: "removed" });
      }

      const basis = String(rights.rights_basis || "");
      if (basis === "authorized" && (!rights.evidence_storage_path || !String(rights.rights_details || "").trim() || !String(rights.attribution || "").trim())) {
        return json({ error: "Hak sahibinden yazılı izin belgesi, hak sahibi adı ve izin kapsamı doğrulanmadan yayınlanamaz." }, 409);
      }
      if (basis === "creative_commons" && (!rights.license_url || !rights.rights_details)) {
        return json({ error: "Creative Commons lisans bağlantısı ve kapsamı doğrulanmadan yayınlanamaz." }, 409);
      }
      if (basis === "public_domain" && (!rights.license_url || !rights.rights_details)) {
        return json({ error: "Kamu malı iddiası için eser/ülke bilgisi ve güvenilir kaynak doğrulanmadan yayınlanamaz." }, 409);
      }
      const providers = rights.moderation_providers && typeof rights.moderation_providers === "object" ? rights.moderation_providers as Record<string, any> : {};
      const findings = Array.isArray(rights.moderation_findings) ? rights.moderation_findings : [];
      if (findings.some((item: any) => ["hive_visual", "hive_audio", "hive_text"].includes(String(item.provider)))) {
        return json({ error: "Güvenlik taramasında risk bulgusu var. İçerik yayınlanamaz; önce uzman incelemesi gerekir." }, 409);
      }
      if (providers.hive?.status !== "processed") {
        return json({ error: "Hive güvenlik taraması tamamlanmadı. Sağlayıcı bağlantısı ve sonuç doğrulanmadan yayın yapılamaz." }, 409);
      }
      if (post.media_type === "video") {
        if (providers.video_audio_fingerprint?.status !== "clear") {
          return json({ error: "Video içindeki müzik/ses için parmak izi işçisi henüz bağlı değil. Bu video güvenli biçimde telif taramasından geçmediği için yayın onayı kapalı." }, 409);
        }
      } else if (post.media_type === "audio") {
        const audioStatus = providers.acrcloud?.status;
        if (!["no_match_in_configured_catalogue", "matched"].includes(String(audioStatus || ""))) {
          return json({ error: "Ses dosyası ACRCloud referans kataloğunda taranmadı. Tarama tamamlanmadan yayın yapılamaz." }, 409);
        }
        if (audioStatus === "matched" && (basis !== "authorized" || !rights.evidence_storage_path)) {
          return json({ error: "Telif eşleşmesi bulundu. Hak sahibinin yazılı izni doğrulanmadığı için yayın engellendi." }, 409);
        }
      }

      const copied = await (admin.storage.from("tikora-play-quarantine") as any).copy(objectPath, objectPath, { destinationBucket: "tikora-play-media" });
      if (copied.error) {
        console.error("TIKORA PLAY quarantine promotion failed:", copied.error.message);
        return json({ error: "Dosya güvenli yayın alanına taşınamadı; içerik karantinada kaldı." }, 502);
      }
      const publicUrl = admin.storage.from("tikora-play-media").getPublicUrl(objectPath).data.publicUrl;
      const postUpdate = await admin.from("posts").update({ media_url: publicUrl }).eq("id", postId).eq("user_id", rights.uploader_id);
      if (postUpdate.error) {
        await admin.storage.from("tikora-play-media").remove([objectPath]);
        return json({ error: "Yayın bağlantısı kaydedilemedi; içerik karantinada kaldı." }, 500);
      }
      const rightsUpdate = await admin.from("tikora_play_rights").update({
        status: "active",
        review_reason: note,
        reviewed_at: new Date().toISOString(),
        reviewed_by: user.id
      }).eq("id", rights.id).eq("status", "under_review");
      if (rightsUpdate.error) {
        await admin.from("posts").update({ media_url: rawUrl }).eq("id", postId);
        await admin.storage.from("tikora-play-media").remove([objectPath]);
        return json({ error: "Yayın kararı kaydedilemedi; dosya karantinada tutuldu." }, 500);
      }
      await admin.storage.from("tikora-play-quarantine").remove([objectPath]);
      return json({ ok: true, action: "approve", status: "active" });
    }

    if (["removed", "rejected"].includes(String(rights.status))) {
      return json({ error: "Kaldırılmış içerik yeniden taranamaz." }, 409);
    }

    const providers = (rights.moderation_providers && typeof rights.moderation_providers === "object")
      ? { ...rights.moderation_providers } as Record<string, any>
      : {};
    const findings = Array.isArray(rights.moderation_findings) ? [...rights.moderation_findings] : [];
    const errors: string[] = [];
    let hiveTaskId = rights.moderation_task_id || null;
    let acrFileId = rights.acrcloud_file_id || null;
    const isVideo = post.media_type === "video";
    const isAudio = post.media_type === "audio";

    // Hive Visual Moderation processes video frames. For long media it is submitted asynchronously.
    const hiveKey = Deno.env.get("HIVE_VISUAL_API_KEY") || Deno.env.get("HIVE_API_KEY");
    // Hive documents visual, audio, text and OCR as separate moderation model types.
    // Defaults are enabled only when an API key is present; a provider project must have these models provisioned.
    const hiveModels = (Deno.env.get("HIVE_MODELS") || Deno.env.get("HIVE_VISUAL_MODELS") || "visual,audio,text,ocr")
      .split(",").map(x => x.trim()).filter(Boolean);
    const hiveApplicableModels = isVideo
      ? hiveModels.filter(model => ["visual", "audio", "text", "ocr", "contextual", "logo"].includes(model))
      : isAudio
        ? hiveModels.filter(model => ["audio", "text"].includes(model))
        : [];
    if ((isVideo || isAudio) && hiveKey && hiveApplicableModels.length > 0) {
      if (action === "scan" && !hiveTaskId) {
        const requestBody: Record<string, unknown> = {
          post_id: postId,
          url: scanMediaUrl,
          metadata: JSON.stringify({ tikora_post_id: postId }),
        };
        requestBody.models = hiveApplicableModels;
        const response = await fetch("https://api.hivemoderation.com/api/v2/task/async", {
          method: "POST",
          headers: { Authorization: `Token ${hiveKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          errors.push("Hive görsel taraması gönderilemedi: " + response.status);
          providers.hive = { status: "error", http_status: response.status };
        } else {
          hiveTaskId = payload?.task_ids?.[0] || payload?.id || payload?.task_id || null;
          providers.hive = { status: hiveTaskId ? "submitted" : "awaiting_result", task_id: hiveTaskId, submitted_at: new Date().toISOString() };
        }
      } else if (action === "refresh" && providers.hive?.status && providers.hive.status !== "not_configured") {
        const response = await fetch("https://api.hivemoderation.com/api/v1/task/posts/" + encodeURIComponent(postId), {
          headers: { Authorization: `Token ${hiveKey}` },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          errors.push("Hive sonuçları alınamadı: " + response.status);
          providers.hive = { ...providers.hive, status: "result_unavailable", http_status: response.status };
        } else {
          const matches = collectVisualFindings(payload);
          const text = JSON.stringify(payload).toLowerCase();
          const pending = /pending|processing|queued/.test(text) && !/complete|success/.test(text);
          providers.hive = {
            ...providers.hive,
            status: pending ? "processing" : (matches.length ? "flagged" : "processed"),
            checked_at: new Date().toISOString(),
          };
          for (const match of matches) findings.push({ provider: "hive_visual", ...match });
        }
      }
    } else if (isVideo) {
      providers.hive = { status: "not_configured", reason: !hiveKey ? "HIVE_VISUAL_API_KEY / HIVE_API_KEY eksik" : "İçerik türüne uygun Hive modelleri yapılandırılmamış", requested_models: hiveApplicableModels };
    }

    // ACRCloud file scanning checks audio-only uploads against the configured rights catalogue.
    // Video soundtrack extraction is a separate media-processing step and is deliberately not faked here.
    const acrToken = Deno.env.get("ACRCLOUD_API_TOKEN");
    const acrContainer = Deno.env.get("ACRCLOUD_FS_CONTAINER_ID");
    const acrRegion = Deno.env.get("ACRCLOUD_REGION") || "eu-west-1";
    if (isAudio && acrToken && acrContainer) {
      const base = `https://api-${acrRegion}.acrcloud.com/api/fs-containers/${encodeURIComponent(acrContainer)}/files`;
      if (action === "scan" && !acrFileId) {
        const response = await fetch(base, {
          method: "POST",
          headers: { Authorization: `Bearer ${acrToken}`, Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ data_type: "audio_url", url: scanMediaUrl, name: "tikora-" + postId }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          errors.push("ACRCloud ses parmak izi taraması gönderilemedi: " + response.status);
          providers.acrcloud = { status: "error", http_status: response.status };
        } else {
          acrFileId = payload?.data?.id || payload?.data?.file_id || null;
          providers.acrcloud = { status: "submitted", file_id: acrFileId, submitted_at: new Date().toISOString() };
        }
      } else if (action === "refresh" && acrFileId) {
        const query = new URLSearchParams({ search: "tikora-" + postId, with_result: "1", per_page: "100" });
        const response = await fetch(base + "?" + query.toString(), {
          headers: { Authorization: `Bearer ${acrToken}`, Accept: "application/json" },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          errors.push("ACRCloud sonuçları alınamadı: " + response.status);
          providers.acrcloud = { ...providers.acrcloud, status: "result_unavailable", http_status: response.status };
        } else {
          const rows = Array.isArray(payload?.data) ? payload.data : [];
          const row = rows.find((item: any) => String(item.id) === String(acrFileId)) || rows[0];
          if (!row || row.state === 0) {
            providers.acrcloud = { ...providers.acrcloud, status: "processing" };
          } else {
            const matches = [
              ...(Array.isArray(row?.results?.music) ? row.results.music : []),
              ...(Array.isArray(row?.results?.cover_songs) ? row.results.cover_songs : []),
              ...(Array.isArray(row?.results?.custom_files) ? row.results.custom_files : []),
            ];
            for (const item of matches) {
              const result = item?.result || {};
              findings.push({
                provider: "acrcloud",
                title: result.title || "Tanımlanan ses kaydı",
                artist: Array.isArray(result.artists) ? result.artists.map((x: any) => x?.name).filter(Boolean).join(", ") : "",
                rights_claim_policy: result.rights_claim_policy || null,
                rights_owners: result.rights_owners || [],
                territories: result.territories || [],
                offset_seconds: item.offset ?? null,
                score: result.score ?? null,
              });
            }
            providers.acrcloud = { ...providers.acrcloud, status: matches.length ? "matched" : (row.state === 1 ? "no_match_in_configured_catalogue" : "scan_error"), state: row.state };
          }
        }
      }
    } else if (isAudio) {
      providers.acrcloud = { status: "not_configured", reason: "ACRCLOUD_API_TOKEN veya ACRCLOUD_FS_CONTAINER_ID eksik" };
    }
    if (isVideo && !acrToken) {
      providers.audio_fingerprint = { status: "not_configured", reason: "Video sesinden parmak izi çıkarmak için ayrı ses çıkarma işçisi ve ACRCloud yapılandırması gerekli" };
    } else if (isVideo && acrToken) {
      providers.audio_fingerprint = { status: "not_scanned_video_audio_requires_extraction", reason: "ACRCloud dosya taraması ses dosyası/indirilebilir ses URL'si ister; MP4 ses akışı bu fonksiyonda henüz çıkarılmıyor." };
    }

    const matched = findings.some((item: any) => item.provider === "acrcloud");
    const visualFlagged = findings.some((item: any) => item.provider === "hive_visual" || item.provider === "hive_audio" || item.provider === "hive_text");
    const hiveState = providers.hive?.status;
    const hiveConfiguredButUnfinished = ["submitted", "processing", "result_unavailable", "error"].includes(String(hiveState || ""));
    const providerStatuses = Object.values(providers).map((item: any) => item?.status);
    const configuredAny = providerStatuses.some(status => status && status !== "not_configured" && status !== "not_scanned_video_audio_requires_extraction");
    const overall = visualFlagged || matched ? "flagged_for_review"
      : hiveConfiguredButUnfinished ? "provider_processing_or_partial"
      : configuredAny ? "provider_processing_or_partial"
      : "provider_setup_required";

    const update = await admin.from("tikora_play_rights").update({
      status: "under_review",
      moderation_status: overall,
      moderation_providers: providers,
      moderation_findings: findings,
      moderation_task_id: hiveTaskId,
      acrcloud_file_id: acrFileId,
      moderation_checked_at: new Date().toISOString(),
      moderation_error: errors.length ? errors.join(" | ") : null,
      review_reason: visualFlagged
        ? "Ses/görüntü güvenlik taraması riskli sınıflandırma buldu; yönetici incelemesi gerekiyor."
        : matched
          ? "Ses parmak izi taramasında eşleşme bulundu; yayın hakkı ve lisans koşulları yönetici tarafından incelenmeli."
          : "Otomatik tarama sonucu henüz tüm telif ve güvenlik kontrollerini kesin olarak doğrulamıyor; yönetici onayı gerekiyor.",
    }).eq("post_id", postId);

    if (update.error) return json({ error: "Tarama sonucu kaydedilemedi." }, 500);
    return json({
      ok: true,
      action,
      status: overall,
      providers,
      findings,
      errors,
      note: "Hive görsel/ses/konuşma sonuçları güvenlik sinyalleridir; ACRCloud eşleşmesi olası kayıt eşleşmesidir. Hiçbiri tek başına telif ihlalinin kesin kanıtı değildir. Tüm içerikler hak ve lisans kontrolü tamamlanana kadar inceleme kuyruğunda tutulur.",
    });
  } catch (error) {
    console.error("TIKORA PLAY moderation scan error:", error?.message || error);
    return json({ error: "Tarama isteği işlenemedi." }, 500);
  }
});
