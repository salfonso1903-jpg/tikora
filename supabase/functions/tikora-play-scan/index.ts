import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const BUCKET_PRIVATE = "tikora-play-quarantine";
const BUCKET_PUBLIC = "media";
const PREFIX = "storage://" + BUCKET_PRIVATE + "/";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const env = (name: string) => Deno.env.get(name)?.trim() || "";
const service = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function parseStorageUri(value: string | null | undefined): string | null {
  if (!value?.startsWith(PREFIX)) return null;
  const path = value.slice(PREFIX.length);
  if (!path || path.startsWith("/") || path.includes("..")) return null;
  return path;
}
function parsePublicMediaPath(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const marker = "/storage/v1/object/public/" + BUCKET_PUBLIC + "/";
    const index = url.pathname.indexOf(marker);
    if (index < 0) return null;
    const path = decodeURIComponent(url.pathname.slice(index + marker.length));
    if (!path || path.startsWith("/") || path.includes("..")) return null;
    return path;
  } catch { return null; }
}
function appendUnique(values: string[], value: string): string[] {
  return values.includes(value) ? values : [...values, value];
}
async function hmacToken(secret: string, postId: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(postId + ":tikora-play-hive-callback")));
  return btoa(String.fromCharCode(...signature)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
type HiveClass = { name: string; score: number; time?: number };
function collectClasses(value: unknown, out: HiveClass[] = [], depth = 0): HiveClass[] {
  if (depth > 20 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    for (const item of value) collectClasses(item, out, depth + 1);
    return out;
  }
  const obj = value as Record<string, unknown>;
  if (Array.isArray(obj.classes)) {
    for (const item of obj.classes) {
      if (!item || typeof item !== "object") continue;
      const cls = item as Record<string, unknown>;
      const name = String(cls.class ?? cls.name ?? "").toLowerCase();
      const score = Number(cls.score ?? cls.confidence ?? 0);
      if (name && Number.isFinite(score)) out.push({ name, score, time: Number(obj.time ?? 0) });
    }
  }
  for (const [key, child] of Object.entries(obj)) {
    if (key !== "classes") collectClasses(child, out, depth + 1);
  }
  return out;
}
function assessClasses(classes: HiveClass[]) {
  const flags: string[] = [];
  for (const item of classes) {
    const label = item.name;
    if (item.score < 0.70 || /^(no_|not_|none|safe|clean)|_not_/.test(label)) continue;
    if (/minor|child.*sexual|sexual.*child|csam|child.*abuse/.test(label) && item.score >= 0.80) {
      flags.push("possible_child_safety_violation");
    } else if (/general_nsfw|porn|nudity|sexual|explicit|suggestive/.test(label)) {
      flags.push("possible_sexual_content");
    } else if (/violence|violent|gore|blood|weapon|gun|explosion|self.harm|graphic/.test(label)) {
      flags.push("possible_violent_or_dangerous_content");
    } else if (/hate|extremis|symbol.*hate|terror/.test(label)) {
      flags.push("possible_hate_or_extremism");
    } else if (/drug|smoking|alcohol/.test(label)) {
      flags.push("possible_restricted_substance_content");
    }
  }
  return [...new Set(flags)];
}
function assessHive(payload: unknown, mediaType: string) {
  const body = (payload && typeof payload === "object" ? payload : {}) as Record<string, any>;
  const projectMap = body.project_status_map && typeof body.project_status_map === "object" ? Object.values(body.project_status_map) as any[] : [];
  const expected = mediaType === "audio" ? ["audio", "text"] : ["visual", "audio", "ocr", "text"];
  const byModel = new Map<string, { state: string; classes: HiveClass[] }>();
  for (const entry of projectMap) {
    const model = String(entry?.moderation_type || entry?.model_type || "").toLowerCase();
    if (!expected.includes(model)) continue;
    const state = String(entry?.status || "").toLowerCase();
    const classes = collectClasses(entry?.model_response ?? entry?.response ?? entry);
    byModel.set(model, { state, classes });
  }
  // Older V2 responses may place a raw model payload in status[].response.
  for (const entry of Array.isArray(body.status) ? body.status : []) {
    const nested = entry?.response;
    const input = nested?.input || {};
    const model = String(input.model_type || input.model || entry?.moderation_type || "").toLowerCase();
    if (!expected.includes(model) || byModel.has(model)) continue;
    const status = String(entry?.status?.message || entry?.status?.code || "success").toLowerCase();
    const classes = collectClasses(nested);
    byModel.set(model, { state: status.includes("fail") || status.includes("error") ? "failed" : "success", classes });
  }
  const missing = expected.filter(model => !byModel.has(model));
  const pending = expected.filter(model => byModel.has(model) && ["pending", "queued", "processing", "in_progress"].includes(byModel.get(model)!.state));
  const failed = expected.filter(model => byModel.has(model) && !["success", "pending", "queued", "processing", "in_progress"].includes(byModel.get(model)!.state));
  const unparsed = expected.filter(model => byModel.has(model) && byModel.get(model)!.state === "success" && byModel.get(model)!.classes.length === 0);
  const classes = expected.flatMap(model => byModel.get(model)?.classes || []);
  if (pending.length && !failed.length && !unparsed.length && !missing.length) {
    return {
      state: "pending",
      flags: [],
      classes: classes.slice(0, 300),
      missing, pending, failed, unparsed,
      modelStates: Object.fromEntries([...byModel.entries()].map(([k,v]) => [k,v.state])),
    };
  }
  if (missing.length || failed.length || unparsed.length || !classes.length) {
    return {
      state: "error",
      flags: ["hive_incomplete_model_results"],
      classes: classes.slice(0, 300),
      missing, pending, failed, unparsed,
      modelStates: Object.fromEntries([...byModel.entries()].map(([k,v]) => [k,v.state])),
    };
  }
  const flags = assessClasses(classes);
  const modelStates = Object.fromEntries(expected.map(model => [model, flags.length ? "flagged" : "clear"]));
  return {
    state: flags.length ? "flagged" : "clear",
    flags,
    classes: classes.slice(0, 300),
    modelStates,
  };
}
function acrHasMatches(data: any): boolean {
  const results = data?.results ?? data?.data?.results ?? {};
  return ["music", "cover_songs", "cover_files", "custom_files"].some(key =>
    Array.isArray(results[key]) && results[key].length > 0
  );
}
async function loadPost(postId: string) {
  const { data: post, error: postError } = await service.from("posts")
    .select("id,user_id,caption,media_url,media_type").eq("id", postId).maybeSingle();
  if (postError || !post) throw new Error("İçerik kaydı bulunamadı.");
  const { data: rights, error: rightsError } = await service.from("tikora_play_rights")
    .select("*").eq("post_id", postId).maybeSingle();
  if (rightsError || !rights) throw new Error("İçeriğin telif kaydı bulunamadı.");
  return { post, rights };
}
async function signedMediaUrl(post: any) {
  const path = parseStorageUri(post.media_url);
  if (path) {
    const { data, error } = await service.storage.from(BUCKET_PRIVATE).createSignedUrl(path, 86400);
    if (error || !data?.signedUrl) throw new Error("Özel tarama dosyası için imzalı bağlantı oluşturulamadı.");
    return { url: data.signedUrl, path };
  }
  if (typeof post.media_url === "string" && /^https:\/\//i.test(post.media_url)) return { url: post.media_url, path: null };
  throw new Error("Tarama için geçerli medya adresi bulunamadı.");
}
async function moveApprovedToPublic(post: any, rights: any) {
  const path = parseStorageUri(post.media_url);
  if (path) {
    const ext = path.match(/(\.[a-z0-9]{2,8})$/i)?.[1] || "";
    const base = ext ? path.slice(0, -ext.length) : path;
    const destination = base + "-approved-" + Date.now() + ext;
    const { error: copyError } = await service.storage.from(BUCKET_PRIVATE).copy(path, destination, { destinationBucket: BUCKET_PUBLIC });
    if (copyError) throw new Error("Onaylanan medya herkese açık yayın alanına aktarılamadı: " + copyError.message);
    const { data } = service.storage.from(BUCKET_PUBLIC).getPublicUrl(destination);
    const { error: updateError } = await service.from("posts").update({ media_url: data.publicUrl }).eq("id", post.id);
    if (updateError) throw new Error("Medya bağlantısı güncellenemedi: " + updateError.message);
    await service.storage.from(BUCKET_PRIVATE).remove([path]);
  }
  const { error } = await service.from("tikora_play_rights").update({
    status: "active",
    reviewed_at: new Date().toISOString(),
    review_reason: rights.review_reason || "Otomatik güvenlik ve telif taramaları temiz; yayınlandı.",
    scan_completed_at: new Date().toISOString(),
    scan_error: null,
  }).eq("post_id", post.id);
  if (error) throw error;
}
async function holdForReview(postId: string, flags: string[], reason: string, scanPatch: Record<string, unknown> = {}) {
  const { data: rights } = await service.from("tikora_play_rights").select("auto_flags").eq("post_id", postId).maybeSingle();
  const merged = (Array.isArray(rights?.auto_flags) ? rights.auto_flags : []);
  const next = flags.reduce(appendUnique, merged);
  await service.from("tikora_play_rights").update({
    ...scanPatch,
    status: "under_review",
    auto_flags: next,
    review_reason: reason,
  }).eq("post_id", postId);
}
async function maybePublishClean(postId: string) {
  const { post, rights } = await loadPost(postId);
  const ready = rights.fingerprint_status === "clear" &&
    (post.media_type === "audio" || rights.video_fingerprint_status === "clear") &&
    rights.visual_safety_status === "clear" &&
    rights.audio_safety_status === "clear" &&
    rights.text_safety_status === "clear";
  if (!ready) return { published: false, state: "under_review", fingerprint: rights.fingerprint_status, visual: rights.visual_safety_status, audio: rights.audio_safety_status, text: rights.text_safety_status };
  await moveApprovedToPublic(post, rights);
  return { published: true, state: "active" };
}
async function submitAcrCloud(post: any) {
  const token = env("ACRCLOUD_BEARER_TOKEN");
  const container = env("ACRCLOUD_CONTAINER_ID");
  if (!token || !container) return { state: "unavailable", error: "ACRCloud erişim anahtarı veya tarama konteyneri ayarlı değil." };
  const { url } = await signedMediaUrl(post);
  const region = env("ACRCLOUD_REGION") || "eu-west-1";
  const endpoint = `https://api-${region}.acrcloud.com/api/fs-containers/${encodeURIComponent(container)}/files`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ data_type: "audio_url", url, name: "tikora-" + post.id }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("ACRCloud dosya taraması reddedildi (" + response.status + ").");
  const file = Array.isArray(payload?.data) ? payload.data[0] : (payload?.data ?? payload);
  const fileId = String(file?.file_id ?? file?.id ?? "");
  if (!fileId) throw new Error("ACRCloud tarama isteği bir dosya kimliği döndürmedi.");
  return { state: "pending", fileId, response: payload };
}
async function submitHive(post: any) {
  const key = env("HIVE_API_KEY");
  if (!key) return { state: "unavailable", error: "Hive API anahtarı ayarlı değil." };
  const { url } = await signedMediaUrl(post);
  const callbackSecret = env("HIVE_CALLBACK_SECRET") || key;
  const token = await hmacToken(callbackSecret, post.id);
  const callback = `${env("SUPABASE_URL")}/functions/v1/tikora-play-scan?action=hive-callback&post_id=${encodeURIComponent(post.id)}&token=${encodeURIComponent(token)}`;
  const models = post.media_type === "audio" ? ["audio", "text"] : ["visual", "audio", "ocr", "text"];
  const form = new FormData();
  form.set("post_id", post.id);
  form.set("user_id", post.user_id);
  form.set("url", url);
  form.set("models", models.join(","));
  form.set("callback_url", callback);
  form.set("legacy", "1");
  const response = await fetch("https://api.hivemoderation.com/api/v2/task/async", {
    method: "POST",
    headers: { Authorization: "Token " + key },
    body: form,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Hive içerik güvenliği taraması başlatılamadı (" + response.status + ").");
  return { state: "pending", taskId: String(payload?.task_id ?? payload?.task_ids?.[0] ?? payload?.id ?? payload?.task?.id ?? ""), response: payload };
}
async function fetchHiveSummary(postId: string) {
  const key = env("HIVE_API_KEY");
  if (!key) throw new Error("Hive API anahtarı ayarlı değil.");
  const response = await fetch("https://api.hivemoderation.com/api/v1/task/posts/" + encodeURIComponent(postId) + "?expand=model_response", {
    headers: { Authorization: "Token " + key, Accept: "application/json" },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Hive tarama özeti alınamadı (" + response.status + ").");
  return payload;
}
async function persistHiveAssessment(postId: string, mediaType: string, payload: unknown) {
  const assessment = assessHive(payload, mediaType);
  if (assessment.state === "error") {
    const patch: Record<string, unknown> = {
      scan_error: "Hive sonucu eksik veya okunamayan model çıktıları içeriyor.",
      scan_provider_results: { hive: { missing: assessment.missing, failed: assessment.failed, unparsed: assessment.unparsed, modelStates: assessment.modelStates } },
    };
    if (assessment.modelStates?.visual) patch.visual_safety_status = assessment.modelStates.visual;
    if (assessment.modelStates?.audio) patch.audio_safety_status = assessment.modelStates.audio;
    if (assessment.modelStates?.ocr || assessment.modelStates?.text) patch.text_safety_status = assessment.modelStates.text || assessment.modelStates.ocr;
    await service.from("tikora_play_rights").update(patch).eq("post_id", postId);
    await holdForReview(postId, assessment.flags, "Hive içerik analizi eksik/okunamayan sonuç döndürdü; otomatik yayın durduruldu.");
    return assessment;
  }
  const modelStates = assessment.modelStates || {};
  const visual = mediaType === "audio" ? "clear" : (modelStates.visual || "not_started");
  const audio = modelStates.audio || "not_started";
  const text = mediaType === "audio"
    ? (modelStates.text || "not_started")
    : (modelStates.text === "clear" && modelStates.ocr === "clear" ? "clear"
      : modelStates.text === "flagged" || modelStates.ocr === "flagged" ? "flagged" : "not_started");
  await service.from("tikora_play_rights").update({
    visual_safety_status: visual,
    audio_safety_status: audio,
    text_safety_status: text,
    scan_provider_results: { hive: { flags: assessment.flags, classes: assessment.classes, modelStates } },
  }).eq("post_id", postId);
  if (assessment.flags.length) {
    await holdForReview(postId, assessment.flags, "Hive görsel/ses/metin analizinde yönetici incelemesi gerektiren içerik işaretlendi.");
  }
  return assessment;
}
async function checkAcrCloud(rights: any) {
  const token = env("ACRCLOUD_BEARER_TOKEN");
  const container = env("ACRCLOUD_CONTAINER_ID");
  const region = env("ACRCLOUD_REGION") || "eu-west-1";
  if (!token || !container || !rights.acrcloud_file_id) return { state: "unavailable" };
  const endpoint = `https://api-${region}.acrcloud.com/api/fs-containers/${encodeURIComponent(container)}/files/${encodeURIComponent(rights.acrcloud_file_id)}`;
  const response = await fetch(endpoint, { headers: { Authorization: "Bearer " + token, Accept: "application/json" } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("ACRCloud tarama sonucu alınamadı (" + response.status + ").");
  const item = Array.isArray(payload?.data) ? payload.data[0] : (payload?.data ?? payload);
  const state = Number(item?.state);
  if (state === 0) return { state: "pending", response: payload };
  if (state === 1) return acrHasMatches(item)
    ? { state: "flagged", flags: ["copyright_audio_match"], response: payload }
    : { state: "clear", response: payload };
  if (state === -1) return { state: "clear", response: payload };
  return { state: "error", error: "ACRCloud medya dosyasını çözümleyemedi.", response: payload };
}
async function refreshScan(postId: string) {
  const { post, rights } = await loadPost(postId);
  const patch: Record<string, unknown> = {};
  const errors: string[] = [];
  const states = ["not_started", "unavailable", "error"];
  if (!rights.acrcloud_file_id && states.includes(rights.fingerprint_status)) {
    try {
      const acr = await submitAcrCloud(post);
      patch.fingerprint_status = acr.state;
      if (acr.fileId) patch.acrcloud_file_id = acr.fileId;
      patch.scan_error = null;
    } catch (error) {
      patch.fingerprint_status = "error";
      errors.push("ACRCloud: " + (error as Error).message);
    }
  }
  const hiveStatuses = [rights.visual_safety_status, rights.audio_safety_status, rights.text_safety_status];
  if (!rights.hive_task_id && hiveStatuses.some(status => states.includes(status))) {
    try {
      const hive = await submitHive(post);
      patch.visual_safety_status = post.media_type === "audio" ? "clear" : hive.state;
      patch.audio_safety_status = hive.state;
      patch.text_safety_status = hive.state;
      if (hive.taskId) patch.hive_task_id = hive.taskId;
    } catch (error) {
      patch.visual_safety_status = "error";
      patch.audio_safety_status = "error";
      patch.text_safety_status = "error";
      errors.push("Hive: " + (error as Error).message);
    }
  }
  if (Object.keys(patch).length) {
    if (errors.length) patch.scan_error = errors.join(" | ");
    await service.from("tikora_play_rights").update(patch).eq("post_id", postId);
  }

  const { rights: current } = await loadPost(postId);
  if (current.hive_task_id && [current.visual_safety_status, current.audio_safety_status, current.text_safety_status].some(status => ["pending", "error", "unavailable"].includes(status))) {
    try {
      const hiveSummary = await fetchHiveSummary(postId);
      await persistHiveAssessment(postId, post.media_type, hiveSummary);
    } catch (error) {
      console.warn("Hive sonucu henüz alınamadı:", (error as Error).message);
    }
  }
  if (current.acrcloud_file_id && current.fingerprint_status === "pending") {
    const acr = await checkAcrCloud(current);
    if (acr.state === "clear") {
      await service.from("tikora_play_rights").update({ fingerprint_status: "clear" }).eq("post_id", postId);
    } else if (acr.state === "flagged") {
      await holdForReview(postId, acr.flags || ["copyright_audio_match"], "ACRCloud referans kataloğunda eşleşen müzik buldu; hak/lisans doğrulanana kadar yayına alınmadı.", { fingerprint_status: "flagged", scan_provider_results: { ...(current.scan_provider_results || {}), acrcloud: acr.response } });
    } else if (acr.state === "error") {
      await holdForReview(postId, ["acrcloud_scan_error"], acr.error || "ACRCloud kontrolü tamamlanamadı.", { fingerprint_status: "error", scan_error: acr.error });
    }
  }
  return await maybePublishClean(postId);
}
async function requireUser(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) throw new Error("Giriş yapman gerekiyor.");
  const jwt = auth.slice(7);
  const { data, error } = await anon.auth.getUser(jwt);
  if (error || !data.user) throw new Error("Oturum doğrulanamadı.");
  return data.user;
}
async function isAdmin(userId: string) {
  const { data } = await service.from("tikora_admins").select("user_id").eq("user_id", userId).maybeSingle();
  return !!data;
}
async function hiveCallback(req: Request, url: URL) {
  const postId = url.searchParams.get("post_id") || "";
  const token = url.searchParams.get("token") || "";
  const secret = env("HIVE_CALLBACK_SECRET") || env("HIVE_API_KEY");
  if (!isUuid(postId) || !secret) return json({ error: "Invalid callback." }, 401);
  const expected = await hmacToken(secret, postId);
  let diff = token.length ^ expected.length;
  for (let i = 0; i < Math.max(token.length, expected.length); i++) diff |= (token.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  if (diff !== 0) return json({ error: "Invalid callback token." }, 401);
  const callbackBody = await req.json().catch(() => ({}));
  const { post } = await loadPost(postId);
  let source = callbackBody;
  try { source = await fetchHiveSummary(postId); } catch (error) {
    console.warn("Hive callback alındı; özet API şu anda erişilebilir değil, callback payload kullanılacak:", (error as Error).message);
  }
  const assessment = await persistHiveAssessment(postId, post.media_type, source);
  const result = await maybePublishClean(postId).catch(error => ({ published: false, error: error.message }));
  return json({ accepted: true, assessment: assessment.state, result });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "Method not allowed." }, 405);
  const url = new URL(req.url);
  if (url.searchParams.get("action") === "hive-callback") return hiveCallback(req, url);
  try {
    const user = await requireUser(req);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const action = String(body.action || url.searchParams.get("action") || "scan");
    if (action === "scan") {
      const postId = String(body.post_id || "");
      if (!isUuid(postId)) return json({ error: "Geçersiz içerik kimliği." }, 400);
      const { post, rights } = await loadPost(postId);
      if (post.user_id !== user.id && !(await isAdmin(user.id))) return json({ error: "Bu içeriği tarama yetkin yok." }, 403);
      if (!parseStorageUri(post.media_url) && !/^https:\/\//i.test(post.media_url || "")) return json({ error: "Medya yolu doğrulanamadı." }, 400);
      if (rights.status !== "under_review") return json({ state: rights.status, message: "İçerik zaten inceleme kuyruğunda değil." });
      const patch: Record<string, unknown> = { scan_started_at: new Date().toISOString(), scan_error: null };
      const results: Record<string, unknown> = {};
      const errors: string[] = [];
      if (rights.fingerprint_status === "not_started" || rights.fingerprint_status === "unavailable" || rights.fingerprint_status === "error") {
        try {
          const acr = await submitAcrCloud(post);
          patch.fingerprint_status = acr.state;
          if (acr.fileId) patch.acrcloud_file_id = acr.fileId;
          results.acrcloud_submit = acr.response || { state: acr.state };
        } catch (error) {
          patch.fingerprint_status = "error";
          errors.push("ACRCloud: " + (error as Error).message);
        }
      }
      if (rights.visual_safety_status === "not_started" || rights.audio_safety_status === "not_started" || rights.text_safety_status === "not_started" || rights.visual_safety_status === "unavailable" || rights.audio_safety_status === "unavailable" || rights.text_safety_status === "unavailable" || rights.visual_safety_status === "error") {
        try {
          const hive = await submitHive(post);
          patch.visual_safety_status = post.media_type === "audio" ? "clear" : hive.state;
          patch.audio_safety_status = hive.state;
          patch.text_safety_status = hive.state;
          if (hive.taskId) patch.hive_task_id = hive.taskId;
          results.hive_submit = hive.response || { state: hive.state };
        } catch (error) {
          patch.visual_safety_status = "error";
          patch.audio_safety_status = "error";
          patch.text_safety_status = "error";
          errors.push("Hive: " + (error as Error).message);
        }
      }
      const providerResults = { ...(rights.scan_provider_results || {}), ...results };
      patch.scan_provider_results = providerResults;
      if (errors.length) patch.scan_error = errors.join(" | ");
      await service.from("tikora_play_rights").update(patch).eq("post_id", postId);
      await holdForReview(postId, errors.length ? ["external_scan_unavailable"] : [], errors.length ? "Dış tarama hizmeti yanıt vermedi; içerik yayına alınmadı." : "Ses/video telif ve görsel/ses güvenlik taramaları sürüyor.");
      return json({
        accepted: true,
        state: "under_review",
        providers: {
          acrcloud: patch.fingerprint_status || rights.fingerprint_status,
          hive: patch.visual_safety_status || rights.visual_safety_status,
        },
        note: "Tüm zorunlu taramalar tamamlanmadan içerik herkese açılmaz.",
      }, 202);
    }
    if (action === "quarantine-reported") {
      const postId = String(body.post_id || "");
      if (!isUuid(postId)) return json({ error: "Geçersiz içerik kimliği." }, 400);
      const { data: report } = await service.from("reports").select("id,report_type,status")
        .eq("post_id", postId).eq("reporter_id", user.id).eq("status", "pending")
        .in("report_type", ["copyright", "child_safety", "sexual_content", "violence_hate", "illegal_activity"])
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!report) return json({ error: "Bu içerik için geçerli bir güvenlik bildirimin yok." }, 403);
      const { post } = await loadPost(postId);
      const privatePath = parseStorageUri(post.media_url);
      if (privatePath) return json({ state: "already_quarantined" });
      const publicPath = parsePublicMediaPath(post.media_url);
      if (!publicPath) return json({ error: "İçerik dosyasının depolama yolu çözülemedi." }, 409);
      const privatePath = publicPath.replace(/(\\.[^./]+)$/, "-reported-" + Date.now() + "$1");
      const copy = await service.storage.from(BUCKET_PUBLIC).copy(publicPath, privatePath, { destinationBucket: BUCKET_PRIVATE });
      if (copy.error) throw new Error("Bildirilen içerik özel alana taşınamadı: " + copy.error.message);
      const remove = await service.storage.from(BUCKET_PUBLIC).remove([publicPath]);
      if (remove.error) throw new Error("Herkese açık kopya kaldırılamadı: " + remove.error.message);
      const update = await service.from("posts").update({ media_url: PREFIX + privatePath }).eq("id", postId);
      if (update.error) throw new Error("İçerik karantina bağlantısı güncellenemedi: " + update.error.message);
      return json({ state: "quarantined" });
    }
    if (action === "refresh") {
      const postId = String(body.post_id || "");
      if (!isUuid(postId)) return json({ error: "Geçersiz içerik kimliği." }, 400);
      if (!(await isAdmin(user.id))) return json({ error: "Yalnızca yönetici tarama sonucunu yenileyebilir." }, 403);
      const { rights } = await loadPost(postId);
      if (rights.acrcloud_file_id && rights.fingerprint_status === "pending") await refreshScan(postId);
      const { rights: current } = await loadPost(postId);
      return json({
        state: current.status,
        fingerprint: current.fingerprint_status,
        visual: current.visual_safety_status,
        audio: current.audio_safety_status,
        text: current.text_safety_status,
        error: current.scan_error,
        flags: current.auto_flags,
      });
    }
    if (action === "approve" || action === "reject") {
      const postId = String(body.post_id || "");
      if (!isUuid(postId) || !(await isAdmin(user.id))) return json({ error: "Yönetici yetkisi doğrulanamadı." }, 403);
      const { post, rights } = await loadPost(postId);
      if (action === "approve") {
        await moveApprovedToPublic(post, { ...rights, review_reason: body.reason || "Yetkili yönetici tarafından belge/itiraz incelemesi sonrası onaylandı." });
        return json({ state: "active" });
      }
      const path = parseStorageUri(post.media_url);
      const publicPath = parsePublicMediaPath(post.media_url);
      await service.from("tikora_play_rights").update({
        status: "removed", reviewed_at: new Date().toISOString(),
        reviewed_by: user.id, review_reason: body.reason || "Yönetici incelemesi sonucu reddedildi.",
      }).eq("post_id", postId);
      if (path) await service.storage.from(BUCKET_PRIVATE).remove([path]);
      if (publicPath) await service.storage.from(BUCKET_PUBLIC).remove([publicPath]);
      return json({ state: "removed" });
    }
    return json({ error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    console.error("TIKORA PLAY scanner error:", (error as Error)?.message || error);
    return json({ error: (error as Error)?.message || "Tarama işlemi tamamlanamadı." }, 400);
  }
});
