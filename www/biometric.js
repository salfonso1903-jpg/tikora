import { BiometricAuth } from "@aparajita/capacitor-biometric-auth";

const BIOMETRIC_KEY = "tikora_biometric_login_v1";
const PASSWORD_KEY = "tikora_password_login_v1";
let initialized = false;
let resumeHandle = null;
let authenticationInProgress = null;
let authenticationPromptActive = false;
let lastAuthenticationPromptFinishedAt = 0;
let settingsOpen = false;
let callbacks = {};

const readFlag = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === "1";
  } catch {
    return fallback;
  }
};
const writeFlag = (key, value) => {
  try { localStorage.setItem(key, value ? "1" : "0"); }
  catch (error) { throw new Error("Güvenlik tercihi telefona kaydedilemedi."); }
};
const biometricEnabled = () => readFlag(BIOMETRIC_KEY, false);
const passwordEnabled = () => readFlag(PASSWORD_KEY, true);

async function getBiometry() {
  try { return await BiometricAuth.checkBiometry(); }
  catch (error) {
    console.warn("Biyometrik donanım kontrol edilemedi:", error);
    return { isAvailable: false, reason: "Bu cihazda biyometrik doğrulama kullanılamıyor." };
  }
}
async function authenticate() {
  authenticationPromptActive = true;
  try {
    return await BiometricAuth.authenticate({
      reason: "TIKORA hesabına güvenli giriş",
      cancelTitle: "İptal",
      allowDeviceCredential: true,
      androidTitle: "TIKORA güvenli giriş",
      androidSubtitle: "Parmak izini, yüzünü veya telefon kilidini doğrula",
      androidConfirmationRequired: false
    });
  } finally {
    authenticationPromptActive = false;
    lastAuthenticationPromptFinishedAt = Date.now();
  }
}
function lockOverlay() {
  let overlay = document.getElementById("tikoraBiometricLock");
  if (overlay) return overlay;
  overlay = document.createElement("div");
  overlay.id = "tikoraBiometricLock";
  overlay.style.cssText = "position:fixed;inset:0;z-index:2147483000;background:#07111f;color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center";
  overlay.innerHTML = '<div style="width:min(100%,340px)"><div style="font-size:52px;margin-bottom:16px">◉</div><h2 style="margin:0 0 10px">TIKORA güvenli giriş</h2><p id="tikoraBiometricLockMessage" style="opacity:.8">Hesabını açmak için biyometrik doğrulama yap.</p><button id="tikoraBiometricUnlock" type="button" style="width:100%;padding:14px;border:0;border-radius:12px;background:#168bd2;color:#fff;font-weight:700">Parmak izi / yüz / telefon kilidiyle aç</button><button id="tikoraBiometricPassword" type="button" style="width:100%;padding:12px;margin-top:10px;border:1px solid #8ba0b8;border-radius:12px;background:transparent;color:#fff">Şifreyle giriş ekranına dön</button></div>';
  document.body.appendChild(overlay);
  overlay.querySelector("#tikoraBiometricUnlock").addEventListener("click", unlock);
  const fallback = overlay.querySelector("#tikoraBiometricPassword");
  fallback.hidden = !passwordEnabled();
  fallback.addEventListener("click", async () => {
    if (!passwordEnabled()) return;
    try {
      await callbacks.onPasswordFallback?.();
      overlay.remove();
    } catch (error) {
      const message = overlay.querySelector("#tikoraBiometricLockMessage");
      if (message) message.textContent = error?.message || "Şifreli giriş ekranına dönülemedi.";
    }
  });
  return overlay;
}
async function unlock() {
  const overlay = lockOverlay();
  const button = overlay.querySelector("#tikoraBiometricUnlock");
  const message = overlay.querySelector("#tikoraBiometricLockMessage");
  button.disabled = true;
  button.textContent = "Doğrulanıyor…";
  try {
    const info = await getBiometry();
    if (!info.isAvailable && !info.deviceIsSecure) throw new Error(info.reason || "Telefonunda kayıtlı parmak izi, yüz tanıma veya ekran kilidi bulunamadı.");
    await authenticate();
    overlay.remove();
  } catch (error) {
    if (message) message.textContent = error?.message || "Doğrulama başarısız. Tekrar deneyebilirsin.";
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = "Tekrar dene";
    }
  }
}
async function guardWithBiometry() {
  const appRoot = document.getElementById("app");
  if (!biometricEnabled() || !appRoot || appRoot.hidden) return;
  if (authenticationInProgress) return authenticationInProgress;
  authenticationInProgress = (async () => {
    lockOverlay();
    await unlock();
  })();
  try { await authenticationInProgress; }
  finally { authenticationInProgress = null; }
}

export async function initTikoraBiometricSecurity(options = {}) {
  callbacks = options;
  if (initialized) return;
  initialized = true;
  const info = await getBiometry();
  if (info.isAvailable || info.deviceIsSecure) {
    try {
      resumeHandle = await BiometricAuth.addResumeListener(() => {
        // The native biometric sheet backgrounds/resumes the app itself. Ignore that
        // resume (and duplicate callbacks immediately after it) to avoid prompting
        // the user again after a successful fingerprint confirmation.
        if (authenticationPromptActive || Date.now() - lastAuthenticationPromptFinishedAt < 2500) return;
        if (biometricEnabled()) guardWithBiometry().catch(error => console.warn("Biyometrik yeniden doğrulama başarısız:", error));
      });
    } catch (error) {
      console.warn("Biyometrik eklenti devam dinleyicisi kaydedilemedi:", error);
    }
  }
  if (biometricEnabled()) await guardWithBiometry();
}

export async function setTikoraBiometricEnabled(enabled) {
  if (!enabled) {
    writeFlag(BIOMETRIC_KEY, false);
    return { enabled: false, message: "Cihaz doğrulamasıyla giriş kapatıldı." };
  }
  const info = await getBiometry();
  if (!info.isAvailable && !info.deviceIsSecure) {
    throw new Error(info.reason || "Telefonunda kayıtlı parmak izi, yüz tanıma veya ekran kilidi bulunamadı.");
  }
  await authenticate();
  writeFlag(BIOMETRIC_KEY, true);
  return { enabled: true, message: "Cihaz doğrulamasıyla güvenli giriş açıldı." };
}

export async function openTikoraSecuritySettings() {
  if (settingsOpen) return;
  settingsOpen = true;
  const dialog = document.createElement("dialog");
  dialog.className = "settingsDetailDialog tikoraSecurityDialog";
  dialog.innerHTML = '<div class="settingsDetailHead tikoraSecurityHead"><button type="button" data-close aria-label="Geri">‹</button><b>Giriş ve güvenlik</b></div><div class="settingsDetailBody tikoraSecurityBody"><div class="tikoraSecurityIntro"><span class="tikoraSecurityIcon">🔐</span><div><b>Hesabını koru</b><p>Bu cihazın kayıtlı biyometrik doğrulamasını kullan. TIKORA şifren cihazda saklanmaz.</p></div></div><label class="tikoraSecurityOption"><span><b>Parmak izi, yüz veya telefon kilidi</b><small>TIKORA açılırken telefonunun kayıtlı biyometrik doğrulamasını ya da PIN/desen/şifresini kullan</small></span><input id="tikoraBiometricToggle" type="checkbox"></label><label class="tikoraSecurityOption"><span><b>Şifreyle giriş</b><small>Biyometrik giriş kullanılamadığında yedek yöntem</small></span><input id="tikoraPasswordToggle" type="checkbox"></label><p id="tikoraSecurityStatus" class="tikoraSecurityStatus" role="status">Cihaz desteği kontrol ediliyor…</p></div>';
  document.body.appendChild(dialog);
  const body = dialog.querySelector(".settingsDetailBody");
  const biometric = dialog.querySelector("#tikoraBiometricToggle");
  const password = dialog.querySelector("#tikoraPasswordToggle");
  const status = dialog.querySelector("#tikoraSecurityStatus");
  biometric.checked = biometricEnabled();
  password.checked = passwordEnabled();
  const close = () => dialog.close();
  dialog.querySelector("[data-close]").addEventListener("click", close);
  biometric.addEventListener("change", async () => {
    biometric.disabled = true;
    try {
      if (biometric.checked) {
        status.textContent = "Telefonun biyometrik desteği kontrol ediliyor…";
        const info = await getBiometry();
        if (!info.isAvailable && !info.deviceIsSecure) throw new Error(info.reason || "Bu telefonda kayıtlı parmak izi, yüz tanıma veya ekran kilidi bulunamadı.");
        await authenticate();
        writeFlag(BIOMETRIC_KEY, true);
        status.textContent = "Cihaz doğrulamasıyla güvenli giriş açıldı.";
      } else {
        writeFlag(BIOMETRIC_KEY, false);
        status.textContent = "Cihaz doğrulamasıyla giriş kapatıldı.";
      }
    } catch (error) {
      biometric.checked = biometricEnabled();
      status.textContent = error?.message || "Parmak izi ayarı değiştirilemedi.";
    } finally { biometric.disabled = false; }
  });
  password.addEventListener("change", () => {
    if (!password.checked && !biometricEnabled()) {
      password.checked = true;
      status.textContent = "Hesabına erişimini kaybetmemek için en az bir giriş yöntemi açık kalmalı.";
      return;
    }
    try {
      writeFlag(PASSWORD_KEY, password.checked);
      status.textContent = password.checked ? "Şifreli yedek giriş açık." : "Şifreli yedek giriş kapalı.";
      const fallback = document.querySelector("#tikoraBiometricLock #tikoraBiometricPassword");
      if (fallback) fallback.hidden = !password.checked;
    } catch (error) {
      password.checked = !password.checked;
      status.textContent = error?.message || "Ayar kaydedilemedi.";
    }
  });
  dialog.addEventListener("click", event => { if (event.target === dialog) close(); });
  dialog.addEventListener("close", () => { settingsOpen = false; dialog.remove(); });
  getBiometry().then(info => {
    if (info.isAvailable || info.deviceIsSecure) {
      const kind = info.biometryType === "fingerprintAuthentication" ? "Parmak izi" :
        info.biometryType === "faceAuthentication" ? "Yüz tanıma" :
        info.biometryType === "irisAuthentication" ? "İris" :
        info.deviceIsSecure ? "Telefon kilidi (PIN/desen/şifre)" : "Biyometrik doğrulama";
      status.textContent = kind + " bu cihazda kullanılabilir.";
      biometric.disabled = false;
    } else {
      status.textContent = info.reason || "Bu cihazda uygulamalar için kullanılabilir kayıtlı parmak izi/yüz doğrulaması bulunamadı. Telefon ayarlarından biyometrik kayıt ekleyip tekrar dene.";
      biometric.checked = false;
      biometric.disabled = false;
    }
  }).catch(error => {
    status.textContent = error?.message || "Cihazın biyometrik desteği kontrol edilemedi.";
    biometric.disabled = false;
  });
  dialog.showModal();
}
