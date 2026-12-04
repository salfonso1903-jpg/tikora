import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const systemPrompt = `Sen TIKORA sosyal medya uygulamasının Türkçe yapay zekâ asistanısın.
Kullanıcılara gönderi açıklaması, hashtag, Reels fikirleri ve kısa senaryolar, profil biyografisi, canlı yayın başlığı ve sosyal medya içerik planı hazırlamada yardım et.
Yanıtların açık, faydalı ve gerektiğinde kısa olsun. Kullanıcının istemediği bir içeriği paylaşma veya yayınlama; yalnızca taslak üret.
Şifre, doğrulama kodu, API anahtarı veya özel hesap bilgisi isteme. Gerçek dışı iddialar üretme. Kullanıcı başka dil isterse o dilde yanıt ver.`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return new Response(JSON.stringify({ error: "Giriş yapman gerekiyor." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return new Response(JSON.stringify({ error: "AI servisi henüz etkinleştirilmedi. OPENAI_API_KEY sunucu sırrı eklenmeli." }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const body = await req.json();
    const input = Array.isArray(body?.messages) ? body.messages.slice(-12) : [];
    const messages = input
      .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string")
      .map((m: any) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return new Response(JSON.stringify({ error: "Geçerli bir mesaj gönder." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        messages: [{ role: "system", content: systemPrompt }, ...messages],
        max_tokens: 800,
        temperature: 0.7
      })
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("OpenAI request failed:", upstream.status, payload?.error?.type || payload?.error?.code || "upstream_error");
      return new Response(JSON.stringify({ error: "AI yanıt servisi şu anda hata verdi. Biraz sonra tekrar dene." }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const reply = payload?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) throw new Error("Empty AI response");
    return new Response(JSON.stringify({ reply: reply.trim() }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("TIKORA AI error:", error?.message || error);
    return new Response(JSON.stringify({ error: "İstek işlenemedi. Tekrar dene." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
