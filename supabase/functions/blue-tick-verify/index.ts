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
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/androidpublisher" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("Google Play API kimlik doğrulaması başarısız.");
  return result.access_token as string;
}

const productIds = new Set(["tikora_blue_tick_monthly", "tikora_blue_tick_yearly"]);
const validStates = new Set(["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"]);

async function refreshVerifiedBadge(admin: ReturnType<typeof createClient>, userId: string, expiry: string | null, state: string, productId: string) {
  const { data: profile, error } = await admin.from("profiles")
    .select("founder_member,founder_alfonso,verified_trial_ends_at")
    .eq("id", userId).maybeSingle();
  if (error || !profile) throw new Error("Profilin mavi tik durumu güncellenemedi.");
  const trialActive = !!profile.verified_trial_ends_at && new Date(profile.verified_trial_ends_at).getTime() > Date.now();
  const paidActive = !!expiry && new Date(expiry).getTime() > Date.now() && validStates.has(state);
  const isVerified = !!profile.founder_member || !!profile.founder_alfonso || trialActive || paidActive;
  const { error: updateError } = await admin.from("profiles").update({
    is_verified: isVerified,
    blue_tick_subscription_expires_at: expiry,
    blue_tick_subscription_status: state,
    blue_tick_subscription_product_id: productId,
  }).eq("id", userId);
  if (updateError) throw new Error("Mavi tik aboneliği profile işlenemedi.");
  return { is_verified: isVerified, active: paidActive, expires_at: expiry };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const packageName = Deno.env.get("TIKORA_ANDROID_PACKAGE_NAME") || "com.tikora.app";
  const serviceAccountRaw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !serviceAccountRaw) {
    return json({ error: "billing_not_configured", message: "Google Play sunucu doğrulama bilgileri yapılandırılmamış." }, 503);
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
  if (!productIds.has(productId) || purchaseToken.length < 20 || purchaseToken.length > 8192) {
    return json({ error: "invalid_purchase" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const account = JSON.parse(serviceAccountRaw);
    const accessToken = await googleAccessToken(account);
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    const purchase = await response.json();
    if (!response.ok) {
      console.error("Google subscription lookup failed:", response.status, purchase?.error?.message || "");
      return json({ error: "google_subscription_not_verified" }, 402);
    }
    const lineItem = Array.isArray(purchase.lineItems)
      ? purchase.lineItems.find((item: { productId?: string }) => item.productId === productId)
      : null;
    const expiry = lineItem?.expiryTime ? new Date(lineItem.expiryTime).toISOString() : null;
    const state = String(purchase.subscriptionState || "SUBSCRIPTION_STATE_UNSPECIFIED");
    const entitled = !!expiry && new Date(expiry).getTime() > Date.now() && validStates.has(state);
    if (!lineItem || !entitled) {
      return json({ error: "subscription_not_active", subscription_state: state, expires_at: expiry }, 402);
    }

    const tokenHash = await sha256(purchaseToken);
    const { data: previous, error: previousError } = await admin.from("blue_tick_google_play_subscriptions")
      .select("id,user_id,acknowledged_at").eq("purchase_token_sha256", tokenHash).maybeSingle();
    if (previousError) throw new Error("Önceki abonelik kaydı kontrol edilemedi.");
    if (previous && previous.user_id !== userData.user.id) return json({ error: "purchase_token_already_used" }, 409);

    const record = {
      user_id: userData.user.id,
      product_id: productId,
      purchase_token_sha256: tokenHash,
      order_id: lineItem.latestSuccessfulOrderId || null,
      subscription_state: state,
      expiry_time: expiry,
      auto_renew_enabled: lineItem.autoRenewingPlan?.autoRenewEnabled === true,
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const { error: saveError } = await admin.from("blue_tick_google_play_subscriptions")
      .upsert(record, { onConflict: "purchase_token_sha256" });
    if (saveError) throw new Error("Abonelik kaydı saklanamadı.");

    let acknowledged = purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
    if (!acknowledged) {
      const ackUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
      const ackResponse = await fetch(ackUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      acknowledged = ackResponse.ok;
      if (!acknowledged) console.error("Google Play subscription acknowledge failed:", ackResponse.status);
    }
    if (acknowledged) {
      await admin.from("blue_tick_google_play_subscriptions")
        .update({ acknowledged_at: new Date().toISOString() }).eq("purchase_token_sha256", tokenHash);
    }

    const badge = await refreshVerifiedBadge(admin, userData.user.id, expiry, state, productId);
    return json({ success: true, verified: true, ...badge, acknowledged, auto_renew_enabled: record.auto_renew_enabled });
  } catch (error) {
    console.error("blue-tick-verify:", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "purchase_verification_failed" }, 500);
  }
});
