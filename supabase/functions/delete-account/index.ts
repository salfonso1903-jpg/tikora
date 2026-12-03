import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Yalnızca POST desteklenir." });
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return reply(401, { error: "Oturum doğrulanamadı." });

  let body: { confirm?: boolean };
  try { body = await req.json(); } catch { return reply(400, { error: "İstek okunamadı." }); }
  if (body.confirm !== true) return reply(400, { error: "Hesap silme onayı eksik." });

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return reply(500, { error: "Sunucu yapılandırması eksik." });
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return reply(401, { error: "Oturum geçersiz veya süresi dolmuş." });
  const uid = authData.user.id;

  // Financial/contractual rows use restrictive foreign keys. Check them first,
  // so an account is never half-deleted when those records require manual review.
  const restricted = [
    ["advertiser_campaigns", "advertiser_id"],
    ["brand_partnerships", "brand_user_id"], ["brand_partnerships", "creator_id"],
    ["creator_earnings_ledger", "creator_id"],
    ["creator_gift_transactions", "creator_id"], ["creator_gift_transactions", "sender_id"],
    ["creator_payout_requests", "creator_id"],
    ["creator_subscriptions", "creator_id"], ["creator_subscriptions", "subscriber_id"]
  ];
  for (const [table, column] of restricted) {
    const check = await admin.from(table).select("id", { count: "exact", head: true }).eq(column, uid);
    if (check.error) return reply(500, { error: "Silme öncesi kayıt kontrolü başarısız. Hiçbir veri silinmedi." });
    if ((check.count || 0) > 0) return reply(409, { error: "Hesabınız mali/işlemsel kayıtlarla ilişkili. Veriler korunarak manuel inceleme gerekiyor." });
  }

  const owned: { bucket_id: string; name: string }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await admin.schema("storage").from("objects")
      .select("bucket_id,name").or(`owner_id.eq.${uid},owner.eq.${uid}`)
      .range(offset, offset + 999);
    if (page.error) return reply(500, { error: "Medya dosyaları kontrol edilemedi. Hesap silinmedi." });
    owned.push(...(page.data || []));
    if (!page.data || page.data.length < 1000) break;
  }
  const grouped = new Map<string, string[]>();
  for (const row of owned) {
    if (!grouped.has(row.bucket_id)) grouped.set(row.bucket_id, []);
    grouped.get(row.bucket_id)!.push(row.name);
  }
  for (const [bucket, names] of grouped) {
    for (let i = 0; i < names.length; i += 100) {
      const removed = await admin.storage.from(bucket).remove(names.slice(i, i + 100));
      if (removed.error) return reply(500, { error: "Medya dosyaları temizlenemedi. Hesap silme durduruldu." });
    }
  }

  const deleted = await admin.auth.admin.deleteUser(uid);
  if (deleted.error) return reply(500, { error: "Hesap silinemedi. Lütfen destekle iletişime geçin." });
  return reply(200, { success: true });
});