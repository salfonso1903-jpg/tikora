import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });
  try {
    const { username, password } = await req.json();
    const clean = String(username || "").trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(clean) || typeof password !== "string" || password.length < 1) {
      return Response.json({ error: "Kullanıcı adı veya şifre hatalı." }, { status: 400, headers: cors });
    }
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: email, error: lookupError } = await admin.rpc("tikora_email_for_username", { p_username: clean });
    if (lookupError || !email) {
      return Response.json({ error: "Kullanıcı adı veya şifre hatalı." }, { status: 401, headers: cors });
    }
    const publicClient = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data, error } = await publicClient.auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      return Response.json({ error: "Kullanıcı adı veya şifre hatalı." }, { status: 401, headers: cors });
    }
    return Response.json({ session: data.session }, { headers: cors });
  } catch {
    return Response.json({ error: "Giriş sırasında bir hata oluştu." }, { status: 400, headers: cors });
  }
});
