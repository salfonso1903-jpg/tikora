// Supabase Edge Function: support-ticket
// Required secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// Optional secrets: OPENAI_API_KEY, RESEND_API_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth = req.headers.get("Authorization") || "";
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return json({ error: "Unauthorized" }, 401);

  let body: { ticketId?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!body.ticketId) return json({ error: "ticketId required" }, 400);

  const admin = createClient(url, serviceKey);
  const { data: ticket, error } = await admin.from("support_tickets")
    .select("id,user_id,category,subject,message,status")
    .eq("id", body.ticketId).maybeSingle();
  if (error || !ticket) return json({ error: "Ticket not found" }, 404);
  if (ticket.user_id !== user.id) return json({ error: "Forbidden" }, 403);

  let reply = "Destek talebin TIKORA ekibine ulaştı. Ekibimiz talebini inceleyip en kısa sürede sana dönüş yapacak. Talebinin durumunu Yardım ve Destek bölümünden takip edebilirsin.";
  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  if (openaiKey) {
    try {
      const ai = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          instructions: "TIKORA adlı sosyal medya uygulamasının Türkçe destek asistanısın. Kısa, nazik ve güvenli bir ilk yanıt ver. Kullanıcının hesabına eriştiğini, işlem yaptığını veya sorunu çözdüğünü iddia etme. Şifre, doğrulama kodu veya özel bilgi isteme. Kesin çözüm bilmiyorsan ekibin inceleyeceğini söyle.",
          input: `Kategori: ${ticket.category}\nKonu: ${ticket.subject}\nKullanıcının mesajı: ${ticket.message}`,
          max_output_tokens: 180,
        }),
      });
      if (ai.ok) {
        const result = await ai.json();
        const output = (result.output || []).flatMap((x: any) => x.content || []).filter((x: any) => x.type === "output_text").map((x: any) => x.text).join("\n").trim();
        if (output) reply = output.slice(0, 2000);
      }
    } catch { /* keep safe fallback reply */ }
  }
  await admin.from("support_tickets").update({ auto_reply: reply, updated_at: new Date().toISOString() }).eq("id", ticket.id);

  const resendKey = Deno.env.get("RESEND_API_KEY");
  const notifyTo = Deno.env.get("SUPPORT_ADMIN_EMAIL") || "07alfonso15@gmail.com";
  const from = Deno.env.get("SUPPORT_FROM_EMAIL");
  let emailSent = false;
  if (resendKey && from) {
    try {
      const mail = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from, to: [notifyTo], subject: `TIKORA destek talebi: ${ticket.subject}`,
          text: `Yeni destek talebi\nKategori: ${ticket.category}\nKullanıcı ID: ${ticket.user_id}\nKonu: ${ticket.subject}\n\n${ticket.message}\n\nOtomatik ilk yanıt: ${reply}`,
        }),
      });
      emailSent = mail.ok;
    } catch { /* ticket remains saved even if email provider is unavailable */ }
  }
  return json({ ok: true, autoReply: reply, emailSent });
});
