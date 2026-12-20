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
    .setProtectedHeader({ alg: "RS256", typ: "JWT" }).setIssuer(account.client_email)
    .setAudience(tokenUri).setIssuedAt(now).setExpirationTime(now + 3600).sign(key);
  const response = await fetch(tokenUri, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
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
  const serviceAccountRaw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  if (!supabaseUrl || !anonKey || !serviceRoleKey)
    return json({ error: "billing_not_configured", message: "Sunucu doğrulaması henüz yapılandırılmamış." }, 503);
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "unauthorized" }, 401);
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: "unauthorized" }, 401);
  let body: { action?: string; product_id?: string; base_plan_id?: string; purchase_token?: string };
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Status refresh also works when Google Play no longer returns an expired purchase token.
  if (body.action === "status") {
    const now = new Date();
    const { data: latest, error: subscriptionError } = await admin.from("blue_tick_google_play_subscriptions")
      .select("subscription_state,expiry_time,base_plan_id").eq("user_id", userData.user.id)
      .order("expiry_time", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    if (subscriptionError) return json({ error: "subscription_status_unavailable" }, 500);
    const expiry = latest?.expiry_time ? new Date(latest.expiry_time) : null;
    const active = !!latest && ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"].includes(latest.subscription_state) &&
      !!expiry && Number.isFinite(expiry.getTime()) && expiry.getTime() > now.getTime();
    const { data: legacy, error: legacyError } = await admin.from("blue_tick_google_play_purchases")
      .select("id").eq("user_id", userData.user.id).in("purchase_state", ["active", "verified"]).limit(1);
    const { data: profile, error: profileLookupError } = await admin.from("profiles")
      .select("founder_slot,founder_member,founder_alfonso,verified_trial_ends_at")
      .eq("id", userData.user.id).maybeSingle();
    if (legacyError || profileLookupError) return json({ error: "entitlement_status_unavailable" }, 500);
    const founder = !!profile?.founder_slot || !!profile?.founder_member || !!profile?.founder_alfonso ||
      userData.user.id === "20dc3e4d-4d5c-463b-95df-4d659bcda82e";
    const trialActive = !!profile?.verified_trial_ends_at &&
      new Date(profile.verified_trial_ends_at).getTime() > now.getTime();
    const verified = active || founder || trialActive || !!legacy?.length;
    const { error: profileError } = await admin.from("profiles").update({
      is_verified: verified,
      blue_tick_subscription_expires_at: expiry?.toISOString() || null,
      blue_tick_subscription_status: latest?.subscription_state || "EXPIRED",
      blue_tick_subscription_product_id: latest ? "tikora_blue_tick" : null,
    }).eq("id", userData.user.id);
    if (profileError) return json({ error: "profile_entitlement_update_failed" }, 500);
    return json({ success: true, verified, active, ad_free: active, is_verified: verified,
      expiry_time: expiry?.toISOString() || null, subscription_state: latest?.subscription_state || "EXPIRED" });
  }

  const productId = String(body.product_id || "");
  const purchaseToken = String(body.purchase_token || "");
  if (productId !== "tikora_blue_tick" || purchaseToken.length < 20 || purchaseToken.length > 8192)
    return json({ error: "invalid_purchase" }, 400);
  if (!serviceAccountRaw) return json({ error: "billing_not_configured", message: "Google Play sunucu doğrulaması henüz yapılandırılmamış." }, 503);
  try {
    const account = JSON.parse(serviceAccountRaw);
    const accessToken = await googleAccessToken(account);
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    const purchase = await response.json();
    if (!response.ok) return json({ error: "google_purchase_not_verified", google_status: response.status }, 402);
    const line = Array.isArray(purchase.lineItems) ? purchase.lineItems.find((x: any) =>
      x.productId === productId && ["monthly", "yearly"].includes(x.offerDetails?.basePlanId)) : null;
    if (!line) return json({ error: "subscription_plan_mismatch" }, 402);
    // The Google Play response is authoritative; never trust the client-supplied plan.
    const verifiedBasePlanId = String(line.offerDetails.basePlanId);
    const state = String(purchase.subscriptionState || "");
    const expiry = line.expiryTime ? new Date(line.expiryTime) : null;
    const now = new Date();
    const active = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"].includes(state) &&
      !!expiry && Number.isFinite(expiry.getTime()) && expiry.getTime() > now.getTime();
    const tokenHash = await sha256(purchaseToken);
    const { data: previous, error: lookupError } = await admin.from("blue_tick_google_play_subscriptions")
      .select("id,user_id").eq("purchase_token_sha256", tokenHash).maybeSingle();
    if (lookupError) throw new Error("Abonelik kaydı okunamadı.");
    if (previous && previous.user_id !== userData.user.id) return json({ error: "purchase_token_already_used" }, 409);
    const row = { user_id: userData.user.id, product_id: productId, base_plan_id: verifiedBasePlanId,
      purchase_token_sha256: tokenHash, order_id: line.latestSuccessfulOrderId || purchase.latestOrderId || null,
      subscription_state: state, expiry_time: expiry?.toISOString() || null,
      auto_renewing: line.autoRenewingPlan?.autoRenewEnabled ?? false, verified_at: now.toISOString() };
    const { error: saveError } = await admin.from("blue_tick_google_play_subscriptions")
      .upsert(row, { onConflict: "purchase_token_sha256" });
    if (saveError) throw new Error("Abonelik kaydı saklanamadı.");
    let acknowledged = purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
    if (active && !acknowledged) {
      const ackUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
      const ack = await fetch(ackUrl, { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({}) });
      acknowledged = ack.ok;
      if (!acknowledged) console.error("Subscription acknowledge failed", ack.status);
    }
    if (acknowledged) await admin.from("blue_tick_google_play_subscriptions")
      .update({ acknowledged_at: now.toISOString() }).eq("purchase_token_sha256", tokenHash);
    const { data: legacy } = await admin.from("blue_tick_google_play_purchases")
      .select("id").eq("user_id", userData.user.id).in("purchase_state", ["active", "verified"]).limit(1);
    const { data: profile } = await admin.from("profiles")
      .select("founder_slot,founder_member,founder_alfonso,verified_trial_ends_at,id")
      .eq("id", userData.user.id).maybeSingle();
    const founder = !!profile?.founder_slot || !!profile?.founder_member || !!profile?.founder_alfonso ||
      userData.user.id === "20dc3e4d-4d5c-463b-95df-4d659bcda82e";
    const trialActive = !!profile?.verified_trial_ends_at && new Date(profile.verified_trial_ends_at).getTime() > now.getTime();
    const verified = active || founder || trialActive || !!legacy?.length;
    const { error: profileError } = await admin.from("profiles").update({
      is_verified: verified,
      blue_tick_subscription_expires_at: expiry?.toISOString() || null,
      blue_tick_subscription_status: state,
      blue_tick_subscription_product_id: productId,
    }).eq("id", userData.user.id);
    if (profileError) throw new Error("Mavi tik yetkisi güncellenemedi.");
    return json({ success: true, verified: true, active, ad_free: active, is_verified: verified,
      expiry_time: expiry?.toISOString() || null, subscription_state: state, base_plan_id: verifiedBasePlanId, acknowledged });
  } catch (error) {
    console.error("blue-tick-subscription-verify:", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "subscription_verification_failed" }, 500);
  }
});
