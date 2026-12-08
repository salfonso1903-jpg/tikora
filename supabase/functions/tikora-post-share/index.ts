import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);
}

function safeHttpsUrl(value: unknown): string {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function notFound(): Response {
  return new Response(
    "<!doctype html><html lang=\"tr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>TIKORA</title><body style=\"font-family:Arial,sans-serif;background:#111;color:#fff;padding:32px\"><h1>Gönderi bulunamadı</h1><p>Bu gönderi kaldırılmış veya paylaşılabilir değil.</p></body></html>",
    { status: 404, headers: { ...corsHeaders, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "GET") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const postId = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(postId)) {
    return notFound();
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  let serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  try {
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    serviceKey = secretKeys.default || serviceKey;
  } catch (error) {
    console.error("TIKORA share page: secret-key configuration could not be parsed");
  }
  if (!supabaseUrl || !serviceKey) {
    console.error("TIKORA share page: Supabase environment is incomplete");
    return new Response("Share page unavailable", { status: 503, headers: corsHeaders });
  }

  // New sb_secret_* keys must be sent only in apikey; legacy service-role JWTs
  // can also be supplied as a bearer token.
  const headers: Record<string, string> = { apikey: serviceKey };
  if (!serviceKey.startsWith("sb_secret_")) headers.Authorization = `Bearer ${serviceKey}`;
  const postResponse = await fetch(
    `${supabaseUrl}/rest/v1/posts?id=eq.${encodeURIComponent(postId)}&select=id,user_id,caption,media_url,media_type&limit=1`,
    { headers },
  );
  if (!postResponse.ok) {
    console.error("TIKORA share page: post lookup failed", postResponse.status);
    return notFound();
  }
  const posts = await postResponse.json();
  const post = Array.isArray(posts) ? posts[0] : null;
  if (!post?.id || !post.user_id) return notFound();

  const profileResponse = await fetch(
    `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(post.user_id)}&select=id,username,avatar_url,is_private&limit=1`,
    { headers },
  );
  if (!profileResponse.ok) {
    console.error("TIKORA share page: profile lookup failed", profileResponse.status);
    return notFound();
  }
  const profiles = await profileResponse.json();
  const profile = Array.isArray(profiles) ? profiles[0] : null;
  // A public share page must never bypass a private account's visibility setting.
  if (!profile || profile.is_private === true) return notFound();

  const username = String(profile.username || "TIKORA kullanıcısı");
  const caption = String(post.caption || "").slice(0, 3000);
  const mediaUrl = safeHttpsUrl(post.media_url);
  const isVideo = post.media_type === "video";
  const pageUrl = new URL(request.url).toString();
  const title = `@${username} · TIKORA gönderisi`;
  const description = caption || "TIKORA'da paylaşılan gönderi";
  const imageMeta = mediaUrl && !isVideo ? `<meta property="og:image" content="${escapeHtml(mediaUrl)}"><meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`;
  const mediaHtml = mediaUrl
    ? (isVideo
      ? `<video controls playsinline preload="metadata" src="${escapeHtml(mediaUrl)}" style="width:100%;max-height:70vh;border-radius:16px;background:#000"></video>`
      : `<img src="${escapeHtml(mediaUrl)}" alt="TIKORA gönderisi" style="width:100%;max-height:70vh;object-fit:contain;border-radius:16px;background:#000">`)
    : "";
  const html = `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description.slice(0, 180))}">
<meta property="og:type" content="article"><meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description.slice(0, 300))}">
<meta property="og:url" content="${escapeHtml(pageUrl)}">${imageMeta}
${isVideo && mediaUrl ? `<meta property="og:video" content="${escapeHtml(mediaUrl)}"><meta property="og:video:secure_url" content="${escapeHtml(mediaUrl)}"><meta property="og:video:type" content="video/mp4">` : ""}
</head><body style="margin:0;padding:24px 16px;background:#101015;color:#f7f7fb;font-family:Arial,sans-serif">
<main style="max-width:620px;margin:0 auto"><header style="display:flex;align-items:center;gap:12px;margin-bottom:18px">
<div style="width:44px;height:44px;border-radius:50%;background:#302544;display:grid;place-items:center;color:#c8a7ff;font-weight:bold">${escapeHtml(username.slice(0,1).toUpperCase())}</div>
<strong>@${escapeHtml(username)}</strong><span style="margin-left:auto;color:#aaa">TIKORA</span></header>
${mediaHtml}<p style="white-space:pre-wrap;line-height:1.55">${escapeHtml(caption)}</p>
</main></body></html>`;

  return new Response(html, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
});
