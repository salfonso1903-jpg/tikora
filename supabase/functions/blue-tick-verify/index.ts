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
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function googleAccessToken(account: { client_email: string; private_key: string; token_uri?: string }) {
  const tokenUri = account.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const key = await importPKCS8(account.private_key, "RS256");
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/androidpublisher",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("Google Play API kimlik doğrulaması başarısız.");
  return result.access_token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const packageName = Deno.env.get("TIKORA_ANDROID_PACKAGE_NAME") || "com.alfonso.tikora";
  const expectedProductId = Deno.env.get("TIKORA_BLUE_TICK_PRODUCT_ID") || "tikora_blue_tick_lifetime";
  const serviceAccountRaw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !serviceAccountRaw) {
    return json({ error: "billing_not_configured", message: "Google Play doğrulama anahtarı sunucuda yapılandırılmamış." }, 503);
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

  let body: { product_id?: string; purchase_token?: string };
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const productId = String(body.product_id || "");
  const purchaseToken = String(body.purchase_token || "");
  if (productId !== expectedProductId || purchaseToken.length < 20 || purchaseToken.length > 8192) {
    return json({ error: "invalid_purchase" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const account = JSON.parse(serviceAccountRaw);
    const accessToken = await googleAccessToken(account);
    // Prefer Google's current ProductPurchaseV2 API for modern one-time products.
    const purchaseV2Url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/productsv2/tokens/${encodeURIComponent(purchaseToken)}`;
    let googleResponse = await fetch(purchaseV2Url, { headers: { Authorization: `Bearer ${accessToken}` } });
    let purchase = await googleResponse.json();
    let purchaseIsValid = false;
    let orderId: string | null = purchase.orderId || null;
    let purchasedAt: string | null = purchase.purchaseCompletionTime
      ? new Date(purchase.purchaseCompletionTime).toISOString()
      : null;
    let acknowledged = purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";

    if (googleResponse.ok) {
      const hasExpectedProduct = Array.isArray(purchase.productLineItem) &&
        purchase.productLineItem.some((item: { productId?: string }) => item.productId === expectedProductId);
      purchaseIsValid = purchase.purchaseStateContext?.purchaseState === "PURCHASED" && hasExpectedProduct;
    } else if (googleResponse.status === 404) {
      // Older legacy-managed products can still be checked with purchases.products.get.
      const legacyUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
      googleResponse = await fetch(legacyUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
      purchase = await googleResponse.json();
      purchaseIsValid = googleResponse.ok && purchase.purchaseState === 0 && purchase.productId === expectedProductId;
      orderId = purchase.orderId || null;
      purchasedAt = purchase.purchaseTimeMillis
        ? new Date(Number(purchase.purchaseTimeMillis)).toISOString()
        : null;
      acknowledged = purchase.acknowledgementState === 1;
    }

    if (!googleResponse.ok || !purchaseIsValid) {
      return json({ error: "google_purchase_not_verified" }, 402);
    }

    const tokenHash = await sha256(purchaseToken);
    const { data: previous, error: previousError } = await admin
      .from("blue_tick_google_play_purchases")
      .select("id,user_id,purchase_state,acknowledged_at")
      .eq("purchase_token_sha256", tokenHash)
      .maybeSingle();
    if (previousError) throw new Error("Önceki satın alma kaydı kontrol edilemedi.");
    if (previous && previous.user_id !== userData.user.id) {
      return json({ error: "purchase_token_already_used" }, 409);
    }
    if (previous?.purchase_state === "refunded" || previous?.purchase_state === "revoked") {
      return json({ error: "purchase_no_longer_valid" }, 409);
    }

    if (!previous) {
      const { error: insertError } = await admin.from("blue_tick_google_play_purchases").insert({
        user_id: userData.user.id,
        product_id: expectedProductId,
        purchase_token_sha256: tokenHash,
        order_id: orderId,
        purchase_state: "active",
        purchased_at: purchasedAt,
        verified_at: new Date().toISOString(),
      });
      if (insertError) {
        const { data: raced, error: raceError } = await admin
          .from("blue_tick_google_play_purchases")
          .select("user_id,purchase_state")
          .eq("purchase_token_sha256", tokenHash)
          .maybeSingle();
        if (raceError || !raced || raced.user_id !== userData.user.id) {
          return json({ error: "purchase_token_already_used" }, 409);
        }
      }
    }

    // The server grants the badge only after Google confirms a completed purchase.
    const { error: profileError } = await admin
      .from("profiles")
      .update({ is_verified: true })
      .eq("id", userData.user.id);
    if (profileError) throw new Error("Doğrulanan satın alma mavi tik hesabına işlenemedi.");

    // Acknowledge non-consumable purchases server-side after granting the entitlement.
    // acknowledgement state was normalized from ProductPurchaseV2 or the legacy API.
    if (!acknowledged) {
      const ackUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
      const ackResponse = await fetch(ackUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      acknowledged = ackResponse.ok;
      if (!acknowledged) console.error("Google Play acknowledge failed with status", ackResponse.status);
    }
    if (acknowledged) {
      await admin.from("blue_tick_google_play_purchases")
        .update({ acknowledged_at: new Date().toISOString() })
        .eq("purchase_token_sha256", tokenHash);
    }

    return json({ success: true, verified: true, is_verified: true, acknowledged });
  } catch (error) {
    console.error("blue-tick-verify:", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "purchase_verification_failed" }, 500);
  }
});
