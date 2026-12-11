import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "https://esm.sh/jose@5";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function googleAccessToken(serviceAccount: { client_email: string; private_key: string; token_uri?: string }) {
  const now = Math.floor(Date.now() / 1000);
  const key = await importPKCS8(serviceAccount.private_key, "RS256");
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/androidpublisher",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(serviceAccount.client_email)
    .setAudience(serviceAccount.token_uri || "https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const response = await fetch(serviceAccount.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) throw new Error("Google Play API kimlik doğrulaması başarısız.");
  return payload.access_token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const packageName = Deno.env.get("TIKORA_ANDROID_PACKAGE_NAME") || "com.alfonso.tikora";
  const serviceAccountRaw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !serviceAccountRaw) {
    return json({ error: "billing_not_configured", message: "Google Play satın alma doğrulaması henüz yapılandırılmadı." }, 503);
  }

  const authorization = req.headers.get("Authorization") || "";
  const jwt = authorization.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "unauthorized" }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: "unauthorized" }, 401);

  let body: { package_id?: string; purchase_token?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const packageId = String(body.package_id || "");
  const purchaseToken = String(body.purchase_token || "");
  if (!/^[a-z0-9_-]{2,80}$/.test(packageId) || purchaseToken.length < 20 || purchaseToken.length > 8192) {
    return json({ error: "invalid_purchase" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const [{ data: account, error: accountError }, { data: creditPackage, error: packageError }] = await Promise.all([
      admin.from("advertiser_accounts").select("id,user_id,status").eq("user_id", userData.user.id).maybeSingle(),
      admin.from("ad_credit_packages").select("id,credit_amount,google_play_product_id,enabled").eq("id", packageId).maybeSingle(),
    ]);
    if (accountError || packageError) throw new Error("Reklam hesabı veya paket bilgisi okunamadı.");
    if (!account || account.status !== "active") return json({ error: "advertiser_not_active" }, 403);
    if (!creditPackage || !creditPackage.enabled) return json({ error: "package_unavailable" }, 404);

    const tokenHash = await sha256(purchaseToken);
    const { data: previous, error: previousError } = await admin
      .from("ad_google_play_purchases")
      .select("id,purchase_state,ledger_entry_id")
      .eq("purchase_token_sha256", tokenHash)
      .maybeSingle();
    if (previousError) throw new Error("Satın alma kaydı kontrol edilemedi.");
    if (previous?.purchase_state === "credited") {
      return json({ success: true, already_credited: true, ledger_entry_id: previous.ledger_entry_id });
    }
    if (previous && previous.purchase_state !== "received" && previous.purchase_state !== "verified") {
      return json({ error: "purchase_not_eligible" }, 409);
    }

    const serviceAccount = JSON.parse(serviceAccountRaw);
    const accessToken = await googleAccessToken(serviceAccount);
    const productId = creditPackage.google_play_product_id;
    const purchaseUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
    const googleResponse = await fetch(purchaseUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const purchase = await googleResponse.json();
    if (!googleResponse.ok || purchase.purchaseState !== 0) {
      return json({ error: "google_purchase_not_verified" }, 402);
    }

    let purchaseId = previous?.id;
    if (!purchaseId) {
      const { data: inserted, error: insertError } = await admin
        .from("ad_google_play_purchases")
        .insert({
          advertiser_id: account.id,
          user_id: userData.user.id,
          package_id: creditPackage.id,
          product_id: productId,
          purchase_token_sha256: tokenHash,
          order_id: purchase.orderId || null,
          purchase_state: "verified",
          verification_payload: {
            purchase_state: purchase.purchaseState,
            consumption_state: purchase.consumptionState,
            acknowledgement_state: purchase.acknowledgementState,
          },
          purchased_at: purchase.purchaseTimeMillis
            ? new Date(Number(purchase.purchaseTimeMillis)).toISOString()
            : null,
          verified_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (insertError) {
        const { data: raced } = await admin.from("ad_google_play_purchases")
          .select("id,purchase_state,ledger_entry_id").eq("purchase_token_sha256", tokenHash).maybeSingle();
        if (raced?.purchase_state === "credited") return json({ success: true, already_credited: true, ledger_entry_id: raced.ledger_entry_id });
        throw new Error("Satın alma kaydı oluşturulamadı.");
      }
      purchaseId = inserted.id;
    } else {
      const { error: updateError } = await admin.from("ad_google_play_purchases")
        .update({ purchase_state: "verified", verified_at: new Date().toISOString() })
        .eq("id", purchaseId);
      if (updateError) throw new Error("Satın alma doğrulama durumu kaydedilemedi.");
    }

    const { data: ledgerId, error: ledgerError } = await admin.rpc("ad_post_wallet_entry", {
      p_advertiser_id: account.id,
      p_entry_type: "purchase_credit",
      p_amount: Number(creditPackage.credit_amount),
      p_idempotency_key: `ad-google-play:${tokenHash}`,
      p_reference_id: purchase.orderId || purchaseId,
      p_description: "Google Play reklam kredisi satın alımı",
      p_metadata: { package_id: creditPackage.id, product_id: productId, order_id: purchase.orderId || null },
    });
    if (ledgerError || !ledgerId) throw new Error("Doğrulanmış satın alma cüzdana işlenemedi.");

    const { error: markError } = await admin.from("ad_google_play_purchases")
      .update({ purchase_state: "credited", ledger_entry_id: ledgerId, credited_at: new Date().toISOString() })
      .eq("id", purchaseId);
    if (markError) throw new Error("Cüzdan işlemi kaydedildi ancak satın alma durumu güncellenemedi.");

    // Consume only after idempotent credit posting. Repeated calls cannot credit twice.
    const consumeUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:consume`;
    const consumeResponse = await fetch(consumeUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!consumeResponse.ok) {
      // The credit is already safely recorded. Log only the status, never the token.
      console.error("Google Play consume failed with status", consumeResponse.status);
    }

    return json({ success: true, credited: Number(creditPackage.credit_amount), currency: "TRY", ledger_entry_id: ledgerId });
  } catch (error) {
    console.error("ad-billing-verify:", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "purchase_verification_failed" }, 500);
  }
});
