import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "https://esm.sh/jose@5";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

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
  if (!response.ok || !result.access_token) throw new Error("Google API auth failed");
  return result.access_token as string;
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const expectedSecret = Deno.env.get("GOOGLE_PLAY_RTDN_SECRET");
  const suppliedSecret = new URL(req.url).searchParams.get("secret");
  if (!expectedSecret || !suppliedSecret || suppliedSecret !== expectedSecret) return json({ error: "unauthorized" }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const packageName = Deno.env.get("TIKORA_ANDROID_PACKAGE_NAME") || "com.alfonso.tikora";
  const serviceAccountRaw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  if (!supabaseUrl || !serviceRoleKey || !serviceAccountRaw) return json({ error: "billing_not_configured" }, 503);
  try {
    const payload = await req.json();
    const encoded = payload?.message?.data;
    if (!encoded) return json({ success: true, ignored: true });
    const decoded = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")));
    const notification = decoded?.subscriptionNotification;
    if (!notification?.purchaseToken || !notification?.subscriptionId) return json({ success: true, ignored: true });
    const tokenHash = await sha256(String(notification.purchaseToken));
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: saved, error: lookupError } = await admin.from("blue_tick_google_play_subscriptions")
      .select("user_id,product_id").eq("purchase_token_sha256", tokenHash).maybeSingle();
    if (lookupError) throw lookupError;
    if (!saved || saved.product_id !== notification.subscriptionId) return json({ success: true, ignored: true });

    const account = JSON.parse(serviceAccountRaw);
    const accessToken = await googleAccessToken(account);
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(notification.purchaseToken)}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    const purchase = await response.json();
    if (!response.ok) throw new Error("Google subscription status refresh failed");
    const lineItem = (purchase.lineItems || []).find((item: { productId?: string }) => item.productId === saved.product_id);
    const expiry = lineItem?.expiryTime ? new Date(lineItem.expiryTime).toISOString() : null;
    const state = String(purchase.subscriptionState || "SUBSCRIPTION_STATE_UNSPECIFIED");
    const validStates = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"];
    const active = !!expiry && new Date(expiry).getTime() > Date.now() && validStates.includes(state);

    const basePlanId = String(lineItem?.offerDetails?.basePlanId || "");
    if (!["monthly", "yearly"].includes(basePlanId)) throw new Error("Google Play returned an unknown base plan.");
    const autoRenew = lineItem?.autoRenewingPlan?.autoRenewEnabled === true;
    const { error: saveError } = await admin.from("blue_tick_google_play_subscriptions").update({
      subscription_state: state, expiry_time: expiry, base_plan_id: basePlanId,
      auto_renew_enabled: autoRenew, auto_renewing: autoRenew,
      order_id: lineItem?.latestSuccessfulOrderId || null,
      verified_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq("purchase_token_sha256", tokenHash);
    if (saveError) throw saveError;

    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("founder_member,founder_alfonso,verified_trial_ends_at").eq("id", saved.user_id).maybeSingle();
    if (profileError || !profile) throw new Error("Profile not found");
    const trialActive = !!profile.verified_trial_ends_at && new Date(profile.verified_trial_ends_at).getTime() > Date.now();
    const verified = !!profile.founder_member || !!profile.founder_alfonso || trialActive || active;
    const { error: updateError } = await admin.from("profiles").update({
      is_verified: verified, blue_tick_subscription_expires_at: expiry,
      blue_tick_subscription_status: state, blue_tick_subscription_product_id: saved.product_id,
    }).eq("id", saved.user_id);
    if (updateError) throw updateError;
    return json({ success: true, active, state, expires_at: expiry });
  } catch (error) {
    console.error("blue-tick-rtdn:", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "notification_processing_failed" }, 500);
  }
});
