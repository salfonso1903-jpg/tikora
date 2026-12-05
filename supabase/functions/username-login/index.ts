import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." });

  try {
    const body = await req.json().catch(() => null);
    const username = typeof body?.username === "string" ? body.username : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const clean = username.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(clean) || password.length < 1 || password.length > 1024) {
      return reply(400, { error: "Kullanıcı adı veya şifre hatalı." });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !serviceKey || !anonKey) return reply(503, { error: "Giriş servisi yapılandırılmamış." });

    const forwarded = req.headers.get("x-forwarded-for") || "";
    const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
      forwarded.split(",").map((part) => part.trim()).filter(Boolean).at(-1) || "unknown";
    const [ipHash, usernameHash] = await Promise.all([sha256(ip), sha256(clean)]);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: allowed, error: rateError } = await admin.rpc("tikora_allow_username_login", {
      p_ip_hash: ipHash,
      p_username_hash: usernameHash,
    });
    if (rateError) {
      console.error("Username login rate-limit check failed:", rateError.message);
      return reply(503, { error: "Giriş güvenlik kontrolü şu anda kullanılamıyor. Biraz sonra tekrar dene." });
    }
    if (allowed !== true) return reply(429, { error: "Çok fazla giriş denemesi yapıldı. Bir süre bekleyip tekrar dene." });

    const { data: email, error: lookupError } = await admin.rpc("tikora_email_for_username", { p_username: clean });
    if (lookupError || !email) return reply(401, { error: "Kullanıcı adı veya şifre hatalı." });

    const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await publicClient.auth.signInWithPassword({ email, password });
    if (error || !data.session) return reply(401, { error: "Kullanıcı adı veya şifre hatalı." });

    return reply(200, { session: data.session });
  } catch (error) {
    console.error("username-login error:", error instanceof Error ? error.message : "unknown");
    return reply(400, { error: "Giriş sırasında bir hata oluştu." });
  }
});