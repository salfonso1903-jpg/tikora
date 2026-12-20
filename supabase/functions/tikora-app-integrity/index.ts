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
function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function googleAccessToken(account: { client_email: string; private_key: string; token_uri?: string }) {
  const tokenUri = account.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const key = await importPKCS8(account.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/playintegrity" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" }).setIssuer(account.client_email)
    .setAudience(tokenUri).setIssuedAt(now).setExpirationTime(now + 3600).sign(key);
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("Google Play Integrity API kimlik doğrulaması başarısız.");
  return result.access_token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const serviceAccountRaw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  const packageName = Deno.env.get("TIKORA_ANDROID_PACKAGE_NAME") || "com.alfonso.tikora";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: "server_not_configured" }, 503);

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "unauthorized" }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: "unauthorized" }, 401);
  let body: { action?: string; nonce?: string; integrity_token?: string; app_version?: string };
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  if (body.action === "challenge") {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const nonce = base64Url(bytes);
    const now = new Date();
    const { error } = await admin.from("tikora_app_integrity_challenges").insert({
      user_id: userData.user.id,
      nonce_sha256: await sha256(nonce),
      expires_at: new Date(now.getTime() + 3 * 60 * 1000).toISOString(),
    });
    if (error) {
      console.error("Integrity challenge storage failed:", error.message);
      return json({ error: "challenge_unavailable" }, 500);
    }
    return json({ success: true, nonce, expires_in_seconds: 180 });
  }

  if (body.action !== "verify") return json({ error: "invalid_action" }, 400);
  const nonce = String(body.nonce || "");
  const integrityToken = String(body.integrity_token || "");
  if (!serviceAccountRaw) return json({ error: "integrity_not_configured" }, 503);
  if (nonce.length < 32 || nonce.length > 128 || integrityToken.length < 100 || integrityToken.length > 20000)
    return json({ error: "invalid_integrity_request" }, 400);

  const nonceHash = await sha256(nonce);
  const now = new Date();
  const { data: challenge, error: challengeReadError } = await admin.from("tikora_app_integrity_challenges")
    .select("id").eq("user_id", userData.user.id).eq("nonce_sha256", nonceHash)
    .is("consumed_at", null).gt("expires_at", now.toISOString()).maybeSingle();
  if (challengeReadError || !challenge) return json({ error: "challenge_invalid_or_expired" }, 401);
  const { data: consumed, error: consumeError } = await admin.from("tikora_app_integrity_challenges")
    .update({ consumed_at: now.toISOString() }).eq("id", challenge.id).is("consumed_at", null)
    .select("id").maybeSingle();
  if (consumeError || !consumed) return json({ error: "challenge_already_used" }, 409);

  try {
    const account = JSON.parse(serviceAccountRaw);
    const accessToken = await googleAccessToken(account);
    const response = await fetch(
      `https://playintegrity.googleapis.com/v1/${encodeURIComponent(packageName)}:decodeIntegrityToken`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ integrity_token: integrityToken }),
      },
    );
    const decoded = await response.json();
    if (!response.ok) {
      await admin.from("tikora_security_events").insert({
        user_id: userData.user.id,
        event_type: "integrity_failed",
        package_name: packageName,
        app_version: body.app_version || null,
        details: { google_status: response.status },
      });
      return json({ error: "integrity_token_rejected" }, 401);
    }

    const payload = decoded.tokenPayloadExternal || {};
    const requestDetails = payload.requestDetails || {};
    const appIntegrity = payload.appIntegrity || {};
    const deviceIntegrity = payload.deviceIntegrity || {};
    const accountDetails = payload.accountDetails || {};
    const deviceVerdicts = Array.isArray(deviceIntegrity.deviceRecognitionVerdict)
      ? deviceIntegrity.deviceRecognitionVerdict : [];
    const timestamp = Number(requestDetails.timestampMillis || 0);
    const requestFresh = Number.isFinite(timestamp) && Math.abs(Date.now() - timestamp) <= 3 * 60 * 1000;
    const requestMatches = requestDetails.requestPackageName === packageName && requestDetails.nonce === nonce && requestFresh;
    const suppliedCertificates = Array.isArray(appIntegrity.certificateSha256Digest)
      ? appIntegrity.certificateSha256Digest.map((x: unknown) => String(x).toUpperCase()) : [];
    const expectedCertificate = String(Deno.env.get("TIKORA_PLAY_SIGNING_CERT_SHA256") || "").replace(/:/g, "").toUpperCase();
    const certificateMatches = !expectedCertificate || suppliedCertificates.includes(expectedCertificate);
    const appRecognized = appIntegrity.appRecognitionVerdict === "PLAY_RECOGNIZED" &&
      appIntegrity.packageName === packageName && certificateMatches;
    const deviceTrusted = deviceVerdicts.includes("MEETS_DEVICE_INTEGRITY");
    const licensingVerdict = String(accountDetails.appLicensingVerdict || "UNEVALUATED");
    const licensed = licensingVerdict === "LICENSED";
    const trusted = requestMatches && appRecognized && deviceTrusted && licensed;
    const eventType = trusted ? "integrity_verified" :
      !appRecognized ? "modified_app_detected" :
      !deviceTrusted ? "device_integrity_failed" : "unrecognized_install";

    const appVersion = String(appIntegrity.versionCode || body.app_version || "").slice(0, 80);
    await admin.from("tikora_security_events").insert({
      user_id: userData.user.id,
      event_type: eventType,
      package_name: packageName,
      app_version: appVersion,
      app_recognition_verdict: String(appIntegrity.appRecognitionVerdict || "UNEVALUATED"),
      device_integrity: deviceVerdicts,
      details: {
        request_matches: requestMatches,
        app_recognition: appIntegrity.appRecognitionVerdict || "UNEVALUATED",
        device_integrity: deviceVerdicts,
        licensing: licensingVerdict,
      },
    });

    if (trusted) {
      await admin.from("tikora_app_integrity_sessions").delete().eq("user_id", userData.user.id);
      const { error: sessionError } = await admin.from("tikora_app_integrity_sessions").insert({
        user_id: userData.user.id,
        package_name: packageName,
        app_version: appVersion,
        app_recognition_verdict: "PLAY_RECOGNIZED",
        device_integrity: deviceVerdicts,
        licensing_verdict: licensingVerdict,
        verified_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 6 * 60 * 60 * 1000).toISOString(),
      });
      if (sessionError) throw new Error("Verified integrity session could not be stored.");
    }

    return json({
      success: true,
      trusted,
      event: eventType,
      app_recognition: appIntegrity.appRecognitionVerdict || "UNEVALUATED",
      device_integrity: deviceVerdicts,
      licensing: licensingVerdict,
    });
  } catch (error) {
    console.error("TIKORA app integrity verification failed:", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "integrity_verification_failed" }, 500);
  }
});
