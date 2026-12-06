import { BiometricAuth } from "@aparajita/capacitor-biometric-auth";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";

const STORAGE_KEY = "tikora.device-auth.enabled";
const AUTH_OPTIONS = {
  allowDeviceCredential: true,
  cancelTitle: "İptal",
  androidTitle: "TIKORA güvenliği",
  androidSubtitle: "Parmak izi, yüz veya telefon kilidiyle doğrula",
  androidConfirmationRequired: false
};

export function initTikoraDeviceAuth(client) {
  if (!client || window.__tikoraDeviceAuthInitialized || !Capacitor.isNativePlatform()) return;
  window.__tikoraDeviceAuthInitialized = true;

  let promptActive = false;
  let signedIn = false;
  let wasBackgrounded = false;
  let authPromptWasBackgrounded = false;
  let lockOverlay = null;
  let backListener = null;

  const enabled = () => {
    try { return localStorage.getItem(STORAGE_KEY) === "1"; }
    catch { return false; }
  };
  const hideLock = () => {
    lockOverlay?.remove();
    lockOverlay = null;
  };
  const showLock = (message = "TIKORA'yı açmak için cihazını doğrula.") => {
    if (!lockOverlay) {
      const overlay = document.createElement("div");
      overlay.id = "tikoraDeviceAuthLock";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(8,10,16,.97);color:#f5f7fb;font-family:Arial,sans-serif;text-align:center";
      const card = document.createElement("div");
      card.style.cssText = "width:100%;max-width:380px;padding:28px 22px;border:1px solid #343b49;border-radius:20px;background:#171a20;box-shadow:0 18px 55px #0008";
      const title = document.createElement("h2");
      title.textContent = "TIKORA cihaz güvenliği";
      title.style.cssText = "margin:0 0 12px;font-size:22px;color:#f5f7fb";
      const status = document.createElement("p");
      status.dataset.authStatus = "1";
      status.style.cssText = "margin:0 0 22px;color:#c4cad4;line-height:1.5";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Yeniden doğrula";
      retry.style.cssText = "display:block;width:100%;min-height:48px;margin:0 0 12px;border:0;border-radius:12px;background:#38bdf8;color:#082033;font-size:16px;font-weight:700";
      retry.addEventListener("click", () => authenticate("TIKORA hesabını aç"));
      const disable = document.createElement("button");
      disable.type = "button";
      disable.textContent = "Cihaz kilidini kapat";
      disable.style.cssText = "display:block;width:100%;min-height:44px;border:1px solid #485160;border-radius:12px;background:#242a33;color:#f5f7fb;font-size:14px";
      disable.addEventListener("click", () => {
        if (!window.confirm("Bu telefonda TIKORA cihaz doğrulamasını kapatmak istiyor musun?")) return;
        try { localStorage.removeItem(STORAGE_KEY); } catch {}
        hideLock();
      });
      card.append(title, status, retry, disable);
      overlay.appendChild(card);
      overlay.addEventListener("keydown", event => {
        if (event.key === "Escape" || event.key === "Backspace") {
          event.preventDefault();
          event.stopPropagation();
        }
      }, true);
      document.body.appendChild(overlay);
      lockOverlay = overlay;
    }
    const status = lockOverlay.querySelector("[data-auth-status]");
    if (status) status.textContent = message;
  };

  async function authenticate(reason = "TIKORA hesabını aç") {
    if (promptActive || !enabled() || !signedIn) return false;
    promptActive = true;
    showLock("TIKORA'yı açmak için parmak izi, yüz veya telefon kilidinle doğrula.");
    try {
      await BiometricAuth.authenticate({ ...AUTH_OPTIONS, reason });
      hideLock();
      return true;
    } catch (error) {
      console.warn("TIKORA cihaz doğrulaması tamamlanmadı:", error);
      const code = String(error?.code || "");
      const cancelled = ["userCancel", "systemCancel", "appCancel", "userFallback"].includes(code);
      showLock(cancelled
        ? "Doğrulama iptal edildi. Giriş ekranına atılmadın; devam etmek için yeniden doğrula."
        : (error?.message || "Cihaz doğrulaması tamamlanamadı. Tekrar dene."));
      return false;
    } finally {
      promptActive = false;
      authPromptWasBackgrounded = false;
    }
  }

  async function refreshUser() {
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      signedIn = !!data?.session?.user;
      return signedIn;
    } catch (error) {
      console.warn("TIKORA cihaz oturumu kontrol edilemedi:", error);
      signedIn = false;
      return false;
    }
  }

  function renderSetting() {
    const root = document.getElementById("settingsHub");
    if (!root || root.querySelector("[data-tikora-device-auth]")) return;
    const group = document.createElement("section");
    group.className = "settingsGroup";
    group.dataset.tikoraDeviceAuth = "1";
    const heading = document.createElement("h3");
    heading.textContent = "Cihaz güvenliği";
    const row = document.createElement("div");
    row.className = "settingsRow";
    const copy = document.createElement("span");
    copy.className = "settingsRowText";
    const title = document.createElement("b");
    title.textContent = "Parmak izi, yüz veya telefon kilidi";
    const detail = document.createElement("small");
    detail.textContent = enabled()
      ? "TIKORA tekrar açıldığında cihaz doğrulaması ister."
      : "Cihaz doğrulaması kapalı.";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = enabled();
    toggle.setAttribute("aria-label", "Cihaz doğrulamasını etkinleştir");
    copy.append(title, detail);
    row.append(copy, toggle);
    group.append(heading, row);
    root.appendChild(group);

    toggle.addEventListener("change", async () => {
      toggle.disabled = true;
      if (!toggle.checked) {
        try { localStorage.removeItem(STORAGE_KEY); } catch {}
        detail.textContent = "Cihaz doğrulaması kapatıldı.";
        toggle.disabled = false;
        return;
      }
      if (!signedIn && !(await refreshUser())) {
        toggle.checked = false;
        detail.textContent = "Önce TIKORA hesabına giriş yapmalısın.";
        toggle.disabled = false;
        return;
      }
      try {
        // Do not infer PIN/pattern availability from checkBiometry() fields.
        // With allowDeviceCredential=true Android itself offers the secure
        // device credential fallback when biometric enrollment is unavailable.
        const availability = await BiometricAuth.checkBiometry();
        console.info("TIKORA cihaz doğrulama durumu:", availability);
        if (promptActive) throw new Error("Cihaz doğrulama penceresi zaten açık.");
        promptActive = true;
        await BiometricAuth.authenticate({
          ...AUTH_OPTIONS,
          reason: "TIKORA cihaz doğrulamasını etkinleştir"
        });
        localStorage.setItem(STORAGE_KEY, "1");
        detail.textContent = "Cihaz doğrulaması etkin. TIKORA tekrar açıldığında sorulacak.";
      } catch (error) {
        toggle.checked = false;
        detail.textContent = error?.message || "Doğrulama etkinleştirilemedi. Telefon kilidini kontrol et.";
        console.warn("TIKORA cihaz doğrulama ayarı kaydedilemedi:", error);
      } finally {
        promptActive = false;
        authPromptWasBackgrounded = false;
        toggle.disabled = false;
      }
    });
  }

  const observer = new MutationObserver(renderSetting);
  observer.observe(document.body, { childList: true, subtree: true });
  renderSetting();

  client.auth.onAuthStateChange((_event, session) => {
    signedIn = !!session?.user;
    if (!signedIn) hideLock();
  });

  App.addListener("backButton", event => {
    if (!lockOverlay) return;
    // Consume Android back while the local device-auth gate is visible.
    history.pushState({ tikoraDeviceAuthLock: true }, "", location.href);
    showLock("TIKORA kilitli. Devam etmek için cihazını doğrula.");
  }).then(handle => { backListener = handle; })
    .catch(error => console.warn("TIKORA geri tuşu koruması başlatılamadı:", error));

  App.addListener("appStateChange", async ({ isActive }) => {
    if (!isActive) {
      if (promptActive) authPromptWasBackgrounded = true;
      else wasBackgrounded = true;
      return;
    }
    if (promptActive || authPromptWasBackgrounded) {
      authPromptWasBackgrounded = false;
      return;
    }
    if (!wasBackgrounded) return;
    wasBackgrounded = false;
    if (enabled() && await refreshUser()) await authenticate();
  }).catch(error => console.warn("TIKORA cihaz kilidi dinleyicisi başlatılamadı:", error));

  refreshUser().then(async hasSession => {
    if (hasSession && enabled()) await authenticate();
  });

  window.addEventListener("pagehide", () => {
    observer.disconnect();
    backListener?.remove?.();
  }, { once: true });
}
